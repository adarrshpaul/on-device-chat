/**
 * DOM primitives for the web task planner. Every target comes from the live DOM of this page (§9):
 * nothing site-specific is hardcoded. Each action returns what changed so the planner can verify it.
 */
import { deepQuerySelectorAll, isWidgetElement, spotlightElement } from "../domUtils";
import { tokens } from "../memory/graphCore";

export const CLICKABLE = "a[href], a:not([href]), button, [role=button], [role=link], [role=tab], [role=treeitem], [role=menuitem], [role=option], summary, input[type=submit], input[type=button], label[for], [onclick], [data-product-id], [class~=btn], [class*=btn-], [class~=button]";

export function visible(el: Element): boolean {
  const h = el as HTMLElement;
  if (!h.isConnected || isWidgetElement(h)) return false;
  if ((h as HTMLButtonElement).disabled || h.getAttribute("aria-disabled") === "true") return false;
  const r = h.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(h);
  return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
}

/** Label for controls with no text (icon buttons): aria/title, img alt, icon class (fa-search), id, name. */
function iconLabel(el: HTMLElement): string {
  const parts: string[] = [];
  const t = el.getAttribute("title"); if (t) parts.push(t);
  const img = el.querySelector("img[alt]"); if (img) parts.push(img.getAttribute("alt") || "");
  const svgT = el.querySelector("svg title"); if (svgT?.textContent) parts.push(svgT.textContent);
  for (const n of [el, ...Array.from(el.querySelectorAll("i, span, svg"))]) {
    const cls = typeof (n as HTMLElement).className === "string" ? (n as HTMLElement).className : (n as SVGElement).getAttribute("class") || "";
    for (const m of cls.matchAll(/(?:^|\s)(?:fa|bi|icon|glyphicon|mdi|ti|lucide)-([a-z0-9-]+)/g)) parts.push(m[1].replace(/-/g, " "));
  }
  for (const k of ["id", "name", "data-testid", "data-test"]) { const v = el.getAttribute(k); if (v) parts.push(v.replace(/[_-]+/g, " ")); }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function labelOf(el: Element): string {
  const h = el as HTMLElement;
  const lb = (el as HTMLInputElement).labels?.[0]?.textContent;
  const txt = h.getAttribute("aria-label") || lb || (h as HTMLInputElement).value && /^(submit|button)$/.test((h as HTMLInputElement).type || "") && (h as HTMLInputElement).value || h.innerText || h.textContent || h.getAttribute("title") || h.getAttribute("placeholder") || "";
  const out = txt.replace(/\s+/g, " ").trim();
  return (out || iconLabel(h)).slice(0, 120);
}

/** 1.2 exact text, 0.9 all words, else share of words matched (x0.7). */
export function matchScore(label: string, target: string): number {
  const L = label.toLowerCase().trim(), T = target.toLowerCase().trim();
  if (!L || !T) return 0;
  if (L === T) return 1.2;
  const lt = tokens(L), tt = tokens(T);
  if (!tt.length) return 0;
  const hit = tt.filter((t) => lt.includes(t)).length;
  if (hit === tt.length) return 0.9 - Math.min(0.1, Math.max(0, lt.length - tt.length) * 0.02);
  return (hit / tt.length) * 0.7;
}

const NATIVE = "a[href], button, input[type=submit], input[type=button], summary";
export function findClickable(target: string, root: ParentNode = document): { el: HTMLElement; score: number; label: string } | null {
  let best = null as { el: HTMLElement; score: number; label: string } | null;
  for (const el of deepQuerySelectorAll<HTMLElement>(CLICKABLE)) {
    if (root !== document && !(root as Node).contains(el)) continue;
    if (!visible(el)) continue;
    const label = labelOf(el); const s = matchScore(label, target);
    // On a tie, a native control beats an ARIA container (e.g. <button> inside <li role=treeitem>).
    if (s > (best?.score ?? 0) || (best !== null && s > 0 && s === best.score && el.matches(NATIVE) && !best.el.matches(NATIVE))) best = { el, score: s, label };
  }
  if (best && !best.el.matches(NATIVE)) {
    const inner = Array.from(best.el.querySelectorAll<HTMLElement>(NATIVE)).find((c) => visible(c) && matchScore(labelOf(c), target) >= best!.score);
    if (inner) best = { ...best, el: inner };
  }
  return best;
}

/**
 * What the user can see changed: URL, title, visible text outside the widget and its overlays, and control
 * states (aria-current/selected/expanded/pressed, checked, values). Mutation counts alone are not proof.
 */
export function pageSignature(): string {
  const parts: string[] = [location.href.split("#")[0], document.title];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => {
    const p = n.parentElement; if (!p || isWidgetElement(p) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) || p.closest("[id^=eo-],[id^=g4-],[class*=eo-spot],[class*=g4-spot],[data-eo-overlay]")) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT; } });
  let text = ""; let n: Node | null; let budget = 200000;
  while ((n = w.nextNode()) && budget > 0) { const t = (n.textContent || "").trim(); if (t) { text += t + "|"; budget -= t.length; } }
  parts.push(String(hash(text)));
  const states = document.querySelectorAll("[aria-current],[aria-selected],[aria-expanded],[aria-pressed],input,select,textarea");
  let st = ""; states.forEach((e) => { if (isWidgetElement(e)) return; const i = e as HTMLInputElement;
    st += `${e.getAttribute("aria-current") || ""}${e.getAttribute("aria-selected") || ""}${e.getAttribute("aria-expanded") || ""}${e.getAttribute("aria-pressed") || ""}${i.checked ? 1 : 0}${i.value?.length ?? ""};`; });
  parts.push(String(hash(st)));
  return parts.join("#");
}
function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const SECRET_PARAM = /token|session|sess|sid|auth|key|code|email|mail|reset|pass|otp|sig|signature|nonce|ticket|jwt/i;
/** pathname + search, without parameters that can carry secrets (they would end up in IndexedDB and exports). */
export function pageKey(u: string | URL = location.href): string {
  const url = new URL(String(u), location.href);
  for (const k of Array.from(url.searchParams.keys())) if (SECRET_PARAM.test(k)) url.searchParams.delete(k);
  return url.pathname + url.search;
}
export function isOtherPageLink(el: Element): string | null {
  const a = el.closest("a[href]") as HTMLAnchorElement | null;
  if (!a) return null;
  const href = a.getAttribute("href") || "";
  if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return null;
  let url: URL; try { url = new URL(a.href, location.href); } catch { return null; }
  if (url.origin !== location.origin) return null;
  if (url.pathname === location.pathname && url.search === location.search) return null; // same page (hash only)
  return pageKey(url);
}

export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value); else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Fields the agent never types into, whatever the user asks. */
export function isSecretField(el: Element): boolean {
  const i = el as HTMLInputElement;
  const meta = `${i.type || ""} ${i.name || ""} ${i.id || ""} ${i.getAttribute("autocomplete") || ""} ${labelOf(i)}`.toLowerCase();
  return i.type === "password" || /\bcc-|card|cvc|cvv|security code|iban|routing|account number|ssn|passport|one-time|otp|\bpin\b/.test(meta);
}

/** Counts DOM mutations (outside the widget) while fn runs and for settleMs after. */
export async function observe<T>(fn: () => T | Promise<T>, settleMs = 700): Promise<{ result: T; mutations: number; changed: boolean; urlBefore: string; urlAfter: string; titleAfter: string }> {
  let mutations = 0;
  const mo = new MutationObserver((recs) => { for (const r of recs) if (!isWidgetElement(r.target as Element)) mutations++; });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const urlBefore = location.href; const sigBefore = pageSignature();
  const result = await fn();
  await new Promise((r) => setTimeout(r, settleMs));
  mo.disconnect();
  return { result, mutations, changed: location.href !== urlBefore || pageSignature() !== sigBefore, urlBefore, urlAfter: location.href, titleAfter: document.title };
}

export function highlight(el: HTMLElement, label?: string) { try { spotlightElement(el, label); } catch { /* cosmetic */ } }

/** Real click sequence (pointer + mouse + click), so frameworks that listen to pointerdown also react. */
export function clickEl(el: HTMLElement) {
  try { el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }); } catch { /* old browsers */ }
  const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
  el.dispatchEvent(new PointerEvent("pointerdown", o)); el.dispatchEvent(new MouseEvent("mousedown", o));
  el.dispatchEvent(new PointerEvent("pointerup", o)); el.dispatchEvent(new MouseEvent("mouseup", o));
  el.click();
}

// ---------- target guard ----------
// The idea (re-check the target right before acting, hit-test it, wait for a control that is not there yet) comes from
// reading github.com/browser-use/jev-ultrafast (MIT, Browser Use). That project is an existing solution for cloud
// browser agents. No code was copied. The code below is our own and runs inside the page.

/** What we remember about a click target at the moment we chose it. */
export interface TargetPrint { label: string; scope: string; dup: boolean }

const SCOPE = "li, tr, article, [role=row], [role=listitem], [role=dialog], dialog, form, fieldset";
/** Digits and spacing are dropped, so a ticking counter in the same card does not look like a different card. */
const norm = (t: string) => t.replace(/\d+/g, "").replace(/\s+/g, " ").trim().toLowerCase();
function scopeText(el: HTMLElement): string {
  const box = el.closest(SCOPE) as HTMLElement | null;
  return box ? norm(box.innerText || box.textContent || "").slice(0, 300) : "";
}
function sameLabel(a: string, b: string): boolean { return a.trim().toLowerCase() === b.trim().toLowerCase(); }
function clickables(): HTMLElement[] { return deepQuerySelectorAll<HTMLElement>(CLICKABLE).filter(visible); }

export function printOf(el: HTMLElement): TargetPrint {
  const label = labelOf(el);
  return { label, scope: scopeText(el), dup: clickables().some((x) => x !== el && sameLabel(labelOf(x), label)) };
}

/** Still the same thing the planner chose: in the page, visible, enabled, same label (and same card when labels repeat). */
export function sameTarget(el: HTMLElement, p: TargetPrint): boolean {
  if (!el.isConnected || !visible(el) || !sameLabel(labelOf(el), p.label)) return false;
  return !p.dup || scopeText(el) === p.scope;
}

/** One new look for the thing we meant. Null when none or more than one thing fits, so we never guess. */
export function refind(p: TargetPrint): HTMLElement | null {
  const hits = clickables().filter((x) => sameLabel(labelOf(x), p.label) && (!p.dup || scopeText(x) === p.scope));
  return hits.length === 1 ? hits[0] : null;
}

/** The element on top at the centre of the target, when it is not the target (a modal, a banner). Null when it can be clicked. */
export function coverOf(el: HTMLElement): HTMLElement | null {
  try { el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }); } catch { /* old browsers */ }
  const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
  const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
  const root = el.getRootNode() as Document | ShadowRoot;
  const top = (typeof root.elementFromPoint === "function" ? root : document).elementFromPoint(x, y) as HTMLElement | null;
  if (!top || top === el || el.contains(top) || top.contains(el) || isWidgetElement(top)) return null;
  if ((top.closest("label") as HTMLLabelElement | null)?.control === el) return null;
  if (top.shadowRoot?.contains(el)) return null;
  return top;
}
export function describeCover(top: HTMLElement): string {
  const t = (top.getAttribute("aria-label") || top.innerText || top.textContent || top.tagName).replace(/\s+/g, " ").trim().slice(0, 60);
  return t ? `"${t}"` : `a <${top.tagName.toLowerCase()}> element`;
}

/** Looks again for a control that the page has not drawn (or has not enabled) yet. Waits at most ms. */
export async function waitForClickable(target: string, ms = 1500, step = 100): Promise<ReturnType<typeof findClickable>> {
  const t0 = Date.now(); let hit = findClickable(target);
  while ((!hit || hit.score < 0.85) && Date.now() - t0 < ms) { await new Promise((r) => setTimeout(r, step)); hit = findClickable(target); }
  return hit;
}

export function findSearchInput(): HTMLInputElement | null {
  const inputs = deepQuerySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), textarea").filter(visible);
  let best: { el: HTMLInputElement; s: number } | null = null;
  for (const el of inputs) {
    let s = 0; const meta = `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute("aria-label") || ""} ${labelOf(el)}`.toLowerCase();
    if (el.type === "search") s += 3; if (el.closest("[role=search], form[role=search], search")) s += 3;
    if (/\bsearch\b|\bfind\b/.test(meta)) s += 2; if (/^(q|query|s|k|keywords?|search|term)$/.test(el.name)) s += 2;
    if (isSecretField(el)) s = 0;
    if (s > (best?.s ?? 0)) best = { el, s };
  }
  return best && best.s >= 2 ? best.el : null;
}

export function priceOf(text: string): number | null {
  const m = text.match(/(?:[$€£₹¥]|USD|EUR|INR|Rs\.?)\s?(\d{1,3}(?:[,.\s]\d{2,3})*[,.\s]\d{3}(?!\d)(?:[.,]\d{1,2}(?!\d))?|\d+(?:[.,]\d{1,2}(?!\d))?)/i) || text.match(/(\d+(?:[.,]\d{1,2})?)\s?(?:€|USD|EUR)/i);
  if (!m) return null;
  // Group marks: 1,033 and 1 033 and 1.033, and the Indian 1,06,406. A mark before one or two last digits is the decimal point.
  const n = Number(m[1].replace(/[\s,.](?=(?:\d{2}[\s,.])*\d{3}(?!\d))/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const ADD_RX = /\b(add(?:\s+\S+){0,6}\s+to\s+(?:cart|basket|bag|trolley)|add to (?:cart|basket|bag)|buy|in den warenkorb)\b/i;
export function addButtons(): HTMLElement[] {
  return deepQuerySelectorAll<HTMLElement>(CLICKABLE)
    .filter((b) => visible(b) && ADD_RX.test(labelOf(b)) && !/\bbuy now\b/i.test(labelOf(b)) && labelOf(b).length <= 60);
}
/** The product card around an add-to-cart button: the smallest ancestor that also shows a price or a heading. */
export function productContainer(btn: HTMLElement): HTMLElement {
  let cur: HTMLElement | null = btn.parentElement; let last = btn;
  while (cur && cur !== document.body) {
    const t = cur.innerText || "";
    if (priceOf(t) !== null || cur.querySelector("h1,h2,h3,h4,[itemprop=name]")) {
      const inside = addButtons().filter((b) => cur!.contains(b));
      const key = (b: HTMLElement) => b.getAttribute("data-product-id") || b.getAttribute("onclick") || b.getAttribute("href") || "";
      const keys = new Set(inside.map(key));
      if (inside.length > 1 && !(keys.size === 1 && !keys.has(""))) return last; // grew past one card
      return cur;
    }
    last = cur; cur = cur.parentElement;
  }
  return last;
}
export function cartCountText(): string {
  const el = deepQuerySelectorAll<HTMLElement>("[id*=cart i], [class*=cart i], [aria-label*=cart i], [data-testid*=cart i]").filter((e) => !isWidgetElement(e) && /\d/.test(e.textContent || "") && (e.textContent || "").length < 40)[0];
  return el?.textContent?.trim() || "";
}

/**
 * A button that opens hidden navigation or a hidden search box (hamburger, magnifier). Only visible, collapsed
 * (aria-expanded not "true") buttons whose label says menu / navigation / search. Nothing site-specific.
 */
export function findRevealToggle(kind: "menu" | "search"): HTMLElement | null {
  const rx = kind === "menu"
    ? /^(?:open |toggle |show )?(?:main |site )?(?:menu|navigation|nav)(?: menu)?$|hamburger|^[☰≡]$/i
    : /^(?:open |toggle |show )?search(?: icon| button| site)?$|^🔍$/i;
  for (const el of deepQuerySelectorAll<HTMLElement>("button, [role=button], summary")) {
    if (!visible(el) || (el as HTMLButtonElement).type === "submit") continue;
    if (el.getAttribute("aria-expanded") === "true") continue;
    if (rx.test(labelOf(el).trim()) || rx.test((el.getAttribute("aria-label") || "").trim())) return el;
  }
  return null;
}

/** Links to other pages that sit inside a small block with a price: product tiles on a listing page. */
export function productLinks(): Array<{ a: HTMLAnchorElement; box: HTMLElement; name: string; price: number | null }> {
  const out: Array<{ a: HTMLAnchorElement; box: HTMLElement; name: string; price: number | null }> = [];
  const seen = new Set<string>();
  for (const a of deepQuerySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!visible(a) || !isOtherPageLink(a) || seen.has(a.href)) continue;
    const name = (a.textContent || "").replace(/\s+/g, " ").trim();
    if (name.length < 3) continue;
    let box: HTMLElement | null = a.parentElement;
    while (box && box !== document.body && priceOf(box.innerText || "") === null) box = box.parentElement;
    if (!box || box === document.body || (box.innerText || "").length > 400) continue;
    seen.add(a.href);
    out.push({ a, box, name, price: priceOf(box.innerText || "") });
  }
  return out;
}

/** Labels of visible buttons and links (unique, short), as plain data for a model to choose from. */
export function visibleLabels(max = 40): string[] {
  const out: string[] = []; const seen = new Set<string>();
  for (const el of deepQuerySelectorAll<HTMLElement>(CLICKABLE)) {
    if (!visible(el)) continue;
    const l = labelOf(el).replace(/\s+/g, " ").trim();
    if (l.length < 2 || l.length > 40 || seen.has(l.toLowerCase())) continue;
    seen.add(l.toLowerCase()); out.push(l);
    if (out.length >= max) break;
  }
  return out;
}

/** What a person can name on this page: visible controls and headings. Used to repair misheard words (closestLabel.ts). */
export function nameableLabels(max = 400): string[] {
  const out = new Set<string>();
  for (const el of deepQuerySelectorAll<HTMLElement>(`${CLICKABLE}, h1, h2, h3, h4`)) {
    if (out.size >= max) break;
    if (!visible(el)) continue;
    const l = labelOf(el).replace(/\s+/g, " ").trim();
    if (l.length >= 3 && l.length <= 60) out.add(l);
  }
  return Array.from(out);
}

/** The visible heading with exactly this text. */
export function findHeading(label: string): HTMLElement | null {
  const n = label.toLowerCase().trim();
  return deepQuerySelectorAll<HTMLElement>("h1, h2, h3, h4").find((h) => visible(h) && labelOf(h).replace(/\s+/g, " ").trim().toLowerCase() === n) ?? null;
}
