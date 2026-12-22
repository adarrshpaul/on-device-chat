/**
 * Page reader: Qwen3.5-0.8B reads the page once in the background and answers questions that the rules cannot (pageMemory.ts).
 *
 * - 489 MB, WebGPU only. It starts to download in the background after the first question without an answer, if the device can take it
 *   (deviceCheck.ts). The chat says so and has a Stop button. After Stop or "Turn off" it never starts by itself again.
 * - Text only: the model cannot act on the page.
 * - Page text is untrusted. The worst a hostile page can do is a wrong sentence, and pageSupport.ts drops sentences that the page does not back.
 * - Only the first MAX_CHARS characters are read. When the text changed since the read, the page is read again before an answer.
 */
import { downloadModel, loadTransformers, oneLoadAtATime } from "../modelLoader";
import { denyModel, getStored, grantModel, hasModelConsent } from "../permissions";
import { canTakeModel } from "../deviceCheck";
import { MODEL_REGISTRY } from "../modelRegistry";
import { isWidgetElement } from "../domUtils";
import { freeState, readIn, stepOf, tell, type State, type Step } from "./pageMemory";
import { saysNotFound, supportFor, type Supported } from "./pageSupport";

const MODEL_ID = "onnx-community/Qwen3.5-0.8B-Text-ONNX";
const MAX_CHARS = 24000, PIECE = 256, QUIET_MS = 1500;
const RULES = "Answer strictly from the text inside <webpage>. Reply with one short plain sentence. If the answer is not in it, reply exactly: Not found on page.";

export interface ReaderState { status: "off" | "loading" | "ready" | "error"; progress: number; reading: boolean; missed: boolean; /** Became ready after a question without an answer: the chat says that the user can ask again. */ askAgain: boolean; error?: string }
let state: ReaderState = { status: "off", progress: 0, reading: false, missed: false, askAgain: false };
const listeners = new Set<(s: ReaderState) => void>();
const set = (n: Partial<ReaderState>) => { state = { ...state, ...n }; listeners.forEach((l) => l(state)); };
export const getReaderState = () => state;
try { if (localStorage.getItem("eo_smart_debug") === "1") (window as any).__eoReader = () => ({ ...state, read: Boolean(read) }); } catch { /* storage blocked, or no window */ }
export function onReaderState(l: (s: ReaderState) => void): () => void { listeners.add(l); l(state); return () => { listeners.delete(l); }; }
export const readerOn = () => hasModelConsent("qwen35-reader");
/** A page question got no answer. The model then downloads in the background, unless the user turned it off or the device cannot take it. */
export function noteMissed(): void {
  if (state.status === "ready") return;
  set({ missed: true });
  if (readerOn() || getStored("model:qwen35-reader")?.decision === "deny") return;
  const m = MODEL_REGISTRY["qwen35-reader"];
  void canTakeModel(m.sizeMB).then((ok) => { if (ok && !readerOn() && getStored("model:qwen35-reader")?.decision !== "deny") return enableReader(`${m.name} (started by itself)`); }).catch(() => undefined);
}

const SKIP = new Set("SCRIPT STYLE SVG NOSCRIPT IFRAME TEMPLATE CANVAS NAV FOOTER ASIDE BUTTON SELECT TEXTAREA".split(" "));
/** The page as compact Markdown: headings, lists, table rows and text. No links, menus or repeated short lines. */
export function pageMarkdown(): string {
  const seen = new Set<string>(), out: string[] = [];
  const text = (e: Element) => ((e as HTMLElement).innerText || e.textContent || "").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/\[\s*(\d+|[a-z])\s*\]/g, "").replace(/\s+/g, " ").trim();
  const push = (s: string) => { if (!s) return; if (s.length < 40 && !/^#|\|/.test(s)) { if (seen.has(s)) return; seen.add(s); } out.push(s); };
  const skip = (e: Element) => SKIP.has(e.tagName.toUpperCase()) || isWidgetElement(e) || e.getAttribute("aria-hidden") === "true" || (typeof e.checkVisibility === "function" && !e.checkVisibility({ checkVisibilityCSS: true }));
  const BLOCK = "h1,h2,h3,h4,h5,h6,p,table,ul,ol";
  const walk = (e: Element) => {
    // Text that stands next to blocks in the same element.
    const loose = Array.from(e.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join(" ").replace(/\s+/g, " ").trim(); if (loose.length > 20) push(loose);
    for (const c of Array.from(e.children)) {
      if (skip(c)) continue; const t = c.tagName.toUpperCase();
      if (/^H[1-6]$/.test(t)) push("#".repeat(Math.min(4, +t[1])) + " " + text(c));
      else if (t === "TABLE" && Array.from((c as HTMLTableElement).rows).some((r) => Array.from(r.cells).some((d) => d.querySelector("h1,h2,h3,h4,h5,h6,table") || text(d).length > 1500))) { for (const r of Array.from((c as HTMLTableElement).rows)) for (const d of Array.from(r.cells)) walk(d); } // a table that only lays out the page
      else if (t === "TABLE") { for (const r of Array.from((c as HTMLTableElement).rows)) { const v = Array.from(r.cells).map(text); if (v.some(Boolean)) push("| " + v.join(" | ") + " |"); } }
      else if (t === "UL" || t === "OL") { for (const li of Array.from(c.children)) { if (skip(li)) continue; if (li.querySelector(BLOCK)) walk(li); else push("- " + text(li)); } }
      else if (t === "P" || t === "PRE" || !c.querySelector(BLOCK + ",div,section,article")) push(text(c));
      else walk(c);
    }
  };
  const all = document.body?.innerText.length ?? 0;
  const main = Array.from(document.querySelectorAll<HTMLElement>('main, article, [role="main"]')).find((e) => !isWidgetElement(e) && e.innerText.length > 0.3 * all) ?? document.body;
  if (main) walk(main);
  const md = out.join("\n"); if (md.length <= MAX_CHARS) return md;
  return md.slice(0, md.lastIndexOf("\n", MAX_CHARS) + 1 || MAX_CHARS);
}

let tk: any = null, lm: any = null, step: Step | null = null, end = new Set<number>(), loading: Promise<void> | null = null;
let stopDownload: AbortController | null = null;
let read: { md: string; state: State; post: string } | null = null, wanted = "", chain: Promise<unknown> = Promise.resolve();
const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => undefined); return p; };
const ids = (s: string): number[] => tk.encode(s, { add_special_tokens: false });

export function loadReader(): Promise<void> {
  if (loading) return loading;
  if (!readerOn()) return Promise.reject(new Error("Permission needed to download the page reader"));
  set({ status: "loading", progress: 0, error: undefined });
  const stop = (stopDownload = new AbortController()).signal;
  const mine: Promise<void> = (async () => {
    const adapter = await (navigator as any).gpu?.requestAdapter().catch(() => null);
    if (!adapter?.features.has("shader-f16")) throw new Error("this browser's graphics support cannot run the model");
    const t = await loadTransformers();
    // Outside the queue, so that voice mode can start during the download.
    await downloadModel(t, MODEL_ID, "q4f16", (f) => set({ progress: Math.min(0.99, f) }), stop);
    if (stop.aborted) throw new Error("stopped");
    await oneLoadAtATime(() => start(t, stop));
  })().catch((e: unknown) => { if (stop.aborted) return; loading = null; set({ status: "error", error: e instanceof Error ? e.message : String(e) }); throw e; });
  loading = mine;
  return mine;
}
/** Sets up the session from the cached files. `stop`: the user turned the reader off meanwhile. */
async function start(t: any, stop: AbortSignal): Promise<void> {
  if (stop.aborted) return;
  tk = await t.AutoTokenizer.from_pretrained(MODEL_ID);
  lm = await t.AutoModelForCausalLM.from_pretrained(MODEL_ID, { dtype: "q4f16", device: "webgpu" });
  end = new Set([lm.generation_config?.eos_token_id, tk.eos_token_id].flat().filter((v: unknown) => v != null) as number[]);
  step = stepOf(t, lm);
  if (stop.aborted) { await unload(); return; }
  set({ status: "ready", progress: 1, missed: false, askAgain: state.missed }); watch();
}
async function unload() { freeState(read?.state ?? null); read = null; step = null; const m = lm; lm = tk = null; await m?.dispose?.(); }
export function enableReader(label = `${MODEL_REGISTRY["qwen35-reader"].name} download`): Promise<void> { grantModel("qwen35-reader", "always", label); return loadReader(); }
/** Turn off and free the GPU memory. The browser keeps the cached files until its data is deleted. */
export async function disableReader() { denyModel("qwen35-reader", `${MODEL_REGISTRY["qwen35-reader"].name} turned off`); stopDownload?.abort(); loading = null; observer?.disconnect(); observer = null; wanted = ""; if (state.status === "ready") await inTurn(unload); set({ status: "off", progress: 0, reading: false, missed: false, askAgain: false }); }

/** Reads this text, unless it is already read. A newer request for other text stops an older read. */
function readPage(md: string): Promise<boolean> {
  wanted = md;
  return inTurn(async () => {
    if (!step || wanted !== md) return false; if (read?.md === md) return true;
    freeState(read?.state ?? null); read = null; if (!md.trim()) return false;
    set({ reading: true });
    try {
      const prompt: string = tk.apply_chat_template([{ role: "system", content: RULES }, { role: "user", content: `<webpage>\n# ${document.title}\n${md.replace(/<\/?webpage>/gi, "")}\n</webpage>\n\nQuestion:@@Q@@` }], { add_generation_prompt: true, tokenize: false, enable_thinking: false });
      const cut = prompt.lastIndexOf("@@Q@@"); const s = await readIn(step, ids(prompt.slice(0, cut)), null, PIECE, () => wanted !== md);
      if (s) read = { md, state: s, post: prompt.slice(cut + 5) };
      return Boolean(s);
    } finally { set({ reading: false }); }
  });
}

let observer: MutationObserver | null = null, timer: ReturnType<typeof setTimeout> | undefined, open = false;
/** The chat is open: only then is it worth the work to read pages in the background. */
export function setReaderActive(on: boolean) { open = on; if (on) soon(); }
function soon() { clearTimeout(timer); timer = setTimeout(() => { if (open && !document.hidden && state.status === "ready") readPage(pageMarkdown()).catch(() => undefined); }, QUIET_MS); }
function watch() {
  observer?.disconnect(); observer = new MutationObserver((l) => { if (l.some((m) => !isWidgetElement(m.target instanceof Element ? m.target : m.target.parentElement))) soon(); });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true }); soon();
}

/** The model's answer with the page text that backs it. "none": the model read the whole page and says that it is not there. "unsure": it said something that the page does not back. Null: not ready. */
export async function askReader(question: string): Promise<(Supported & { ms: number }) | "none" | "unsure" | null> {
  if (state.status !== "ready") return null;
  if (state.askAgain) set({ askAgain: false });
  const md = pageMarkdown(); const t0 = performance.now();
  if (!(await readPage(md))) return null;
  const said = await inTurn(async () => { if (!step || read?.md !== md) return ""; const r = await tell(step, read.state, ids(` ${question.replace(/<\/?webpage>/gi, "").slice(0, 400)}${read.post}`), end, 60, null); return tk.decode(r.ids, { skip_special_tokens: true }) as string; });
  try { if (localStorage.getItem("eo_smart_debug") === "1") (window as any).__eoReaderSaid = said; } catch { /* storage blocked */ }
  if (saysNotFound(said)) return said && md.length < MAX_CHARS * 0.9 ? "none" : "unsure";
  const ok = supportFor(question, said, md, document.title);
  return ok ? { ...ok, ms: Math.round(performance.now() - t0) } : "unsure";
}
