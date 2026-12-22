/**
 * Web task planner: runs typed steps (intents.ts) against the live DOM, verifies each one, continues across
 * full page loads (sessionStorage), and uses graph memory (GrafeoDB) to reach pages that are not linked from
 * the current page. Decisions here are rules over the live DOM, no model; every message says so.
 *
 * Safety: never types into password/card/OTP fields, never presses a payment button, and every click goes
 * through SafetyGate.checkAndConfirm (irreversible actions need the user's confirmation in the widget).
 */
import { SafetyGate } from "../safetyGate";
import { deepQuerySelectorAll } from "../domUtils";
import { graphMemory } from "../memory/graphMemory";
import { profileStore } from "../memory/profileStore";
import { tokens } from "../memory/graphCore";
import { parseGoal, toText, describe, type Intent } from "./intents";
import {
  addButtons, cartCountText, clickEl, coverOf, describeCover, findClickable, findRevealToggle, findSearchInput, highlight, isOtherPageLink, isSecretField, labelOf,
  findHeading, matchScore, nameableLabels, observe, pageKey, printOf, priceOf, productContainer, productLinks, refind, sameTarget, setNativeValue, visible, visibleLabels, waitForClickable,
} from "./dom";
import { closestInSentence, closestLabel, didYouMean, type Closest } from "../closestLabel";
import { smartMode } from "../smart/smartMode";
import { liquidPick, LIQUID_NAME } from "../smart/liquidHelper";
import { recallPage } from "../memory/semanticRecall";
import { PLAN_SCHEMA, buildPickPrompt, buildPlanPrompt, looksActionable, pickSchema, validatePick, validatePlan } from "../smart/modelIntents";
import { recordCurrentPage, markNavigation, exploreSite, memoryActivated } from "./recorder";
import { freshOffer, type Offer } from "./offers";
import { spokenDoneLine, spokenPlanLine } from "../spokenAnswer";

export const DECIDER = "Rule planner on the live page (no model)";
export const GRAPH_DECIDER = "path from graph memory (GrafeoDB)";
const CONT_KEY = "eo_plan_continuation";
const MAX_HOPS = 6;

export interface StepLog { step: string; ok: boolean; note: string }
export interface Continuation { goal: string; remaining: string[]; log: StepLog[]; hops: number; expectKey?: string; ts: number; routineId?: string; pendingStep?: string; usedGraph?: boolean; viaModel?: boolean; modelBy?: string; planText?: string; runId?: string }
export type Emit = (text: string, meta?: { ok?: boolean; final?: boolean }) => void;
type StepResult = { ok: boolean; note: string; usedGraph?: boolean; searchFirst?: string; nextRemaining?: string[]; needsChoice?: boolean; usedModel?: boolean; modelBy?: string };

/** "A" + "B" -> "A and B" without repeats (names of the models that helped in this task). */
function joinBy(a?: string, b?: string): string { return [...new Set([...(a ? a.split(" and ") : []), ...(b ? [b] : [])])].join(" and "); }

/** Ad scripts and widgets add #fragments to the URL. A hash-only change is not a page change (text changes still count). */
const noHash = (u: string) => u.split("#")[0];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The run that is going now. Each lesson outcome points back to it as evidence (an id only, no goal text). */
let activeRun: { id: string; source: "agent" | "routine" } = { id: "", source: "agent" };
function newRunId(): string { const a = new Uint8Array(6); crypto.getRandomValues(a); return "run-" + Array.from(a, (b) => b.toString(16).padStart(2, "0")).join(""); }

/** Lessons: what this page needed before. Stored in graph memory of the active profile; never blocks a step. */
async function learn(kind: string, note: string, ok: boolean): Promise<void> {
  try {
    if (!memoryActivated()) return;
    const prof = profileStore.peek() ?? (await profileStore.active());
    if (!prof.prefs.graphMemory) return;
    await graphMemory.write(prof.id, (g) => g.recordLesson(location.pathname, kind, note, ok, Date.now(), { source: activeRun.source, runId: activeRun.id }));
    await graphMemory.flushNow(); // the next click may leave the page; a delayed save would be lost
  } catch { /* graph unavailable: the Profiles panel shows why */ }
}
async function knows(kind: string): Promise<boolean> {
  try {
    if (!memoryActivated()) return false;
    const prof = profileStore.peek() ?? (await profileStore.active());
    if (!prof.prefs.graphMemory) return false;
    return await graphMemory.read(prof.id, (g) => g.lessonsFor(location.pathname).some((l) => l.kind === kind && l.wins > l.fails));
  } catch { return false; }
}

/**
 * Smart mode helper 1: free wording -> typed steps. Returns null when Smart mode is off, the request is not an
 * action, or the model output fails the guards. The caller then uses the older pipeline.
 */
export async function planWithModel(goal: string): Promise<Intent[] | null> {
  if (!smartMode.isReady() || !looksActionable(goal)) return null;
  try {
    const raw = await smartMode.promptJSON(buildPlanPrompt(goal, document.title, visibleLabels(25)), PLAN_SCHEMA);
    return validatePlan(raw, goal);
  } catch { return null; }
}

/**
 * Model helper 2: when no control matches the words, let an on-device model choose among the visible labels.
 * Chrome's built-in AI first (Smart mode). Otherwise the opt-in Liquid LFM3 model, which acts only when it is
 * clearly sure (liquidHelper.ts). `by` names the model for the message to the user.
 */
async function smartPick(target: string): Promise<{ el: HTMLElement; label: string; by: string; engine: string } | null> {
  if (smartMode.isReady()) {
    const labels = visibleLabels(40); if (labels.length < 2) return null;
    try {
      const choice = validatePick(await smartMode.promptJSON(buildPickPrompt(target, labels), pickSchema(labels), 6000), labels);
      const hit = choice ? findClickable(choice) : null;
      return hit && hit.score >= 0.85 ? { el: hit.el, label: hit.label, by: "Chrome's on-device AI", engine: "Chrome's on-device AI" } : null;
    } catch { return null; }
  }
  try {
    const pick = await liquidPick(target, visibleLabels(25));
    const hit = pick ? findClickable(pick.label) : null;
    if (!pick || !hit || hit.score < 0.85) return null;
    // A link to the page the user is on cannot satisfy "go to X". Held-out runs showed LFM3 picking "Home" on the home page.
    const href = hit.el.closest("a")?.href;
    if (href && noHash(href) === noHash(location.href)) return null;
    return { el: hit.el, label: hit.label, by: `${LIQUID_NAME} (p=${pick.p.toFixed(2)})`, engine: LIQUID_NAME };
  } catch { return null; }
}

/** Open a hidden menu or search box (a click, so it goes through the permission mode and safety gate). */
async function reveal(kind: "menu" | "search"): Promise<boolean> {
  const t = findRevealToggle(kind); if (!t) return false;
  const g = await gate("click", t, `Open ${kind}`); if (!g.ok) return false;
  highlight(t, `Open ${kind}`); clickEl(t); await sleep(450);
  return true;
}

export function pendingContinuation(): Continuation | null {
  try {
    const raw = sessionStorage.getItem(CONT_KEY); if (!raw) return null;
    const c = JSON.parse(raw) as Continuation;
    if (Date.now() - c.ts > 90_000) { sessionStorage.removeItem(CONT_KEY); return null; }
    return c;
  } catch { return null; }
}
function saveContinuation(c: Continuation) { try { sessionStorage.setItem(CONT_KEY, JSON.stringify({ ...c, ts: Date.now() })); } catch { /* blocked */ } }
function clearContinuation() { try { sessionStorage.removeItem(CONT_KEY); } catch { /* blocked */ } }

/**
 * true when the planner should take this goal: every part parses, and it is not a plain "go to <section>" of
 * this same page (the existing in-page scroll gate handles those).
 */
export function shouldTake(goal: string): boolean {
  const steps = parseGoal(goal);
  if (!steps) return false;
  if (steps.length === 1 && steps[0].kind === "navigate") {
    const t = steps[0].target;
    const hit = findClickable(t);
    if (hit && hit.score >= 0.85) {
      const href = hit.el.closest("a")?.getAttribute("href") || "";
      const id = href.length > 1 && href.startsWith("#") ? decodeURIComponent(href.slice(1)) : "";
      return !(id && (document.getElementById(id) || document.getElementsByName(id).length)); // only real in-page sections stay with the older gate
    }
    return sectionMissing(t);
  }
  return true;
}

/**
 * The same two checks the agent harness runs before a tool: the permission mode (plan_only blocks, ask_all asks)
 * and the irreversible-action gate (pay, delete, send … need the user's confirmation in the widget).
 */
export async function gate(action: "click" | "type" | "select" | "submit", el: HTMLElement | null, what: string, value?: string): Promise<{ ok: boolean; note: string }> {
  const pre = await SafetyGate.runPreHooks("browse", { action, target: what, ...(value !== undefined ? { text: value } : {}) });
  if (!pre.proceed) return { ok: false, note: `Not done: ${pre.reason || "blocked by the permission mode"}` };
  const res = await SafetyGate.checkAndConfirm({ actionType: action, element: el, targetDescription: what, value });
  if (!res.allowed) return { ok: false, note: `Not done: ${res.reason || res.classification.reason || "blocked by the safety gate"}` };
  return { ok: true, note: "" };
}
const confirmClick = (el: HTMLElement, what: string) => gate("click", el, what);

/**
 * After a click that should open another page: resolves "url-changed" when the URL changed while this script
 * still runs (client-side routing), or "unchanged" after timeoutMs. On a full page load it never resolves,
 * and the next page resumes from the saved continuation.
 */
function waitForPageChange(before: string, timeoutMs = 4000): Promise<"url-changed" | "unchanged"> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => { if (noHash(location.href) !== noHash(before)) return resolve("url-changed"); if (Date.now() - t0 > timeoutMs) return resolve("unchanged"); setTimeout(tick, 100); };
    tick();
  });
}

/** Click and report what changed. If the click leaves the page, the caller must have saved the continuation. */
export async function clickAndVerify(picked: HTMLElement, what: string): Promise<StepResult> {
  // Guard (idea from jev-ultrafast, see dom.ts): remember the target, check it is not covered, then check again after
  // the user's confirmation, because the page can change while the confirm card is open. A changed target is looked
  // for once by its label. If it is gone or ambiguous we do not click.
  let el = picked; const print = printOf(el);
  const coveredNote = (top: HTMLElement) => `Not clicked: "${print.label}" is covered by ${describeCover(top)}. Close that first, then ask me again.`;
  const cover0 = coverOf(el); if (cover0) return { ok: false, note: coveredNote(cover0) };
  const go = await confirmClick(el, what); if (!go.ok) return { ok: false, note: go.note };
  if (!sameTarget(el, print)) {
    const fresh = refind(print);
    if (!fresh) return { ok: false, note: `Not clicked: "${print.label}" changed or went away while I waited. Ask me again.` };
    el = fresh;
  }
  const cover1 = coverOf(el); if (cover1) return { ok: false, note: coveredNote(cover1) };
  highlight(el, what);
  const toKey = isOtherPageLink(el);
  if (toKey) markNavigation(labelOf(el));
  const o = await observe(() => clickEl(el), toKey ? 300 : 700);
  if (toKey && o.urlAfter === o.urlBefore) await waitForPageChange(o.urlBefore);
  clearContinuation(); // still running: either client-side routing or no page change
  if (noHash(location.href) !== noHash(o.urlBefore)) return { ok: true, note: `Clicked "${labelOf(el)}"; now on "${document.title}".` };
  if (o.changed) return { ok: true, note: `Clicked "${labelOf(el)}"; the page changed.` };
  return { ok: false, note: `Clicked "${labelOf(el)}" but nothing on the page changed.` };
}

// ---------- misheard words ----------

/** A question that waits for an answer: "Did you mean X?". One at a time, on this page only. */
export interface Guess { options: string[]; rest: string[]; ts: number }
let pendingGuess: Guess | null = null;
/** Returns the waiting question and clears it. Older than two minutes: gone. */
export function takeGuess(): Guess | null {
  const g = pendingGuess; pendingGuess = null;
  return g && Date.now() - g.ts < 120_000 ? g : null;
}
function askGuess(c: Closest, rest: string[]): StepResult {
  pendingGuess = { options: c.options, rest, ts: Date.now() };
  return { ok: false, needsChoice: true, note: didYouMean(c.options) };
}
/** For a sentence no rule understood. Returns the question to ask, or null when nothing on the page is close. */
export function guessFromSentence(text: string): string | null {
  const c = closestInSentence(text, nameableLabels());
  return c.kind === "none" ? null : askGuess(c, []).note;
}
/** Goes to something named exactly as on the page: clicks a control (through the safety gate) or scrolls to a heading. */
async function goToLabel(label: string, c: Continuation, rest: string[]): Promise<StepResult> {
  const hit = findClickable(label);
  if (hit && hit.score >= 0.85) {
    const other = isOtherPageLink(hit.el);
    if (other) saveContinuation({ ...c, remaining: rest, expectKey: other, hops: c.hops + 1 });
    return clickAndVerify(hit.el, hit.label);
  }
  const h = findHeading(label);
  if (!h) return { ok: false, note: `"${label}" is no longer on this page.` };
  h.scrollIntoView({ block: "start" }); highlight(h, label); await sleep(400);
  const r = h.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight ? { ok: true, note: `Here is "${label}".` } : { ok: false, note: `I could not scroll to "${label}".` };
}
/** Runs the option the user confirmed. */
export async function runGuess(label: string, rest: string[]): Promise<StepResult> {
  const r = await goToLabel(label, { goal: label, remaining: [], log: [], hops: 0, ts: Date.now() }, rest);
  if (r.ok) await recordCurrentPage().catch(() => undefined);
  return r;
}

// ---------- step executors ----------

async function doPay(): Promise<StepResult> {
  const btn = deepQuerySelectorAll<HTMLElement>("button, input[type=submit], [role=button]").find((b) => visible(b) && /\b(pay|place order|complete (?:purchase|order)|buy now|submit order)\b/i.test(labelOf(b)));
  if (btn) highlight(btn, "You press this");
  return { ok: true, note: "I stop before payment. I never type card numbers, passwords or codes, and I never press Pay or Place order. " + (btn ? `Check the order, then press "${labelOf(btn)}" yourself.` : "Check the order and pay yourself.") };
}

async function doSearch(term: string, c: Continuation): Promise<StepResult> {
  let input = findSearchInput(); let via = "";
  if (!input) {
    const known = await knows("reveal-search");
    const opened = await reveal("search"); input = findSearchInput();
    if (opened) await learn("reveal-search", "The search box is behind a Search button", !!input);
    if (input) via = known ? " (this page needed the Search button before: saved lesson)" : " (opened the Search button first)";
  }
  if (!input) return { ok: false, note: "I can't find a search box on this page." };
  const g = await gate("type", input, `Search box: ${term}`, term); if (!g.ok) return { ok: false, note: g.note };
  const countTerm = () => ((document.body?.innerText || "").toLowerCase().split(term.toLowerCase()).length - 1);
  const termBefore = countTerm(); // the word may already be on the page (a category named like it)
  highlight(input, "Search");
  input.focus(); setNativeValue(input, term);
  const form = input.form;
  const goesAway = !!form && (form.method || "get").toLowerCase() === "get" && !form.hasAttribute("onsubmit");
  if (goesAway) { saveContinuation(c); markNavigation(`search ${term}`); }
  const o = await observe(() => {
    if (form?.requestSubmit) form.requestSubmit();
    else { for (const t of ["keydown", "keypress", "keyup"]) input.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })); }
  }, 300);
  if (goesAway && o.urlAfter === o.urlBefore) await waitForPageChange(o.urlBefore);
  clearContinuation();
  const moved = () => noHash(location.href) !== noHash(o.urlBefore);
  if (moved()) return { ok: true, note: `Searched for "${term}"${via}; ${document.title ? `now on "${document.title}"` : "results updated"}.` };
  // The Enter key did not move the page. Prefer pressing the search button next to the box over weak evidence:
  // text can change for other reasons (ads, banners) and can even contain the search word.
  let btn = findClickable("search", form || document);
  if (!(btn && btn.score >= 0.85) && !form) { // no form: look for the button in the containers around the box
    let box: HTMLElement | null = input.parentElement;
    for (let up = 0; up < 4 && box && box !== document.body; up++, box = box.parentElement) {
      const h = findClickable("search", box); if (h && h.score >= 0.85) { btn = h; break; }
    }
  }
  if (btn && btn.score >= 0.85) { saveContinuation(c); return clickAndVerify(btn.el, `Search for ${term}`); }
  // No button to press: accept the page's own reaction only if the term now shows up more often than before typing.
  if (o.changed && countTerm() > termBefore) return { ok: true, note: `Searched for "${term}"${via}; results updated on this page.` };
  return { ok: false, note: `Typed "${term}" but the page did not react.` };
}

function labelForControl(el: HTMLInputElement | HTMLSelectElement): string {
  const own = labelOf(el); const fs = el.closest("fieldset")?.querySelector("legend")?.textContent || "";
  return `${fs} ${own} ${(el as HTMLInputElement).value || ""}`.replace(/\s+/g, " ").trim();
}

/** Many sites write a checkbox name beside the box without a <label>: the first line of the smallest parent with text and one box. */
function textBeside(box: HTMLInputElement): string {
  for (let e = box.parentElement, up = 0; e && up < 4; e = e.parentElement, up++) {
    if (e.querySelectorAll("input").length > 1) return "";
    const t = (e.innerText || "").trim();
    if (t) return t.split("\n")[0].trim();
  }
  return "";
}

/** Presses the button of a result after the user said yes. The safety gate still runs. */
export async function openOffer(o: Offer): Promise<StepResult> {
  const now = await freshOffer(o);
  if (!now?.button) return { ok: false, note: "That result changed while I waited. Ask me again, so I read the new price." };
  now.el.scrollIntoView({ block: "center" });
  await sleep(300);
  return clickAndVerify(now.button, `${labelOf(now.button)}: ${o.title}`);
}

async function doFilter(text: string): Promise<StepResult> {
  const want = new Set(tokens(text));
  const lower = text.toLowerCase();
  const done: string[] = [];
  let changedAny = false;
  const g = await gate("select", null, `Filters: ${text}`); if (!g.ok) return { ok: false, note: g.note };
  let applyBlocked = "";
  const o = await observe(async () => {
    // 1) checkboxes / radios whose own label is a word of the request (e.g. a brand)
    for (const box of deepQuerySelectorAll<HTMLInputElement>("input[type=checkbox], input[type=radio]").filter((b) => !isSecretField(b))) {
      const own = (box.labels?.[0]?.textContent || box.getAttribute("aria-label") || textBeside(box) || box.value || "").trim();
      const lt = tokens(own); if (!lt.length || lt.length > 4) continue;
      // "1 Stop" must not match "non-stop", and a name shown twice on the page is one filter: a second click would clear it.
      const digits = own.match(/\d+/g) ?? [];
      if (digits.some((d) => !new RegExp(`\\b${d}\\b`).test(lower)) || done.includes(`${own} ✓`)) continue;
      if (lt.every((t) => want.has(t)) && !box.checked) { clickEl(box); done.push(`${own} ✓`); changedAny = true; }
    }
    // 2) price limit -> select option or number field
    const pm = lower.match(/(?:under|below|less than|cheaper than|max(?:imum)?|up to|at most|<)\s*(?:[$€£₹]\s*)?(\d+(?:\.\d+)?)/);
    const sortAsc = /\b(cheapest first|lowest price|low to high|price ascending|sort by price)\b/.test(lower);
    const sortDesc = /\b(high to low|most expensive|price descending)\b/.test(lower);
    for (const sel of deepQuerySelectorAll<HTMLSelectElement>("select").filter(visible)) {
      const opts = Array.from(sel.options);
      let pick: HTMLOptionElement | undefined;
      if (pm) pick = opts.find((op) => new RegExp(`\\b${pm[1]}\\b`).test(op.text + " " + op.value) && /under|below|less|max|up to|-|–|to/i.test(op.text + " " + op.value + " " + labelForControl(sel)));
      if (!pick && sortAsc) pick = opts.find((op) => /low to high|lowest|ascending|price-asc|asc/i.test(op.text + " " + op.value));
      if (!pick && sortDesc) pick = opts.find((op) => /high to low|highest|descending|price-desc|desc/i.test(op.text + " " + op.value));
      if (!pick) { const t = opts.find((op) => { const ot = tokens(op.text); return ot.length > 0 && ot.length <= 3 && ot.every((x) => want.has(x)); }); if (t) pick = t; }
      if (pick && sel.value !== pick.value) { setNativeValue(sel, pick.value); done.push(`${labelForControl(sel).split(" ").slice(0, 3).join(" ")}: ${pick.text}`); changedAny = true; }
    }
    if (pm) for (const inp of deepQuerySelectorAll<HTMLInputElement>("input[type=number], input[type=range], input[type=text]").filter((i) => visible(i) && /max|price.?to|to.?price|upper|highest/i.test(`${i.name} ${i.id} ${labelOf(i)}`))) {
      setNativeValue(inp, pm[1]); done.push(`${labelOf(inp) || "max price"} = ${pm[1]}`); changedAny = true; break;
    }
    // 3) an explicit Apply button, if the page has one
    const apply = deepQuerySelectorAll<HTMLElement>("button, input[type=submit], [role=button]").find((b) => visible(b) && /^(apply|apply filters?|update|update results|show results|filter|go|done)$/i.test(labelOf(b)));
    if (changedAny && apply) {
      const ga = await gate("click", apply, labelOf(apply));
      if (ga.ok) { clickEl(apply); done.push(`pressed "${labelOf(apply)}"`); } else applyBlocked = ga.note;
    }
  }, 900);
  if (!changedAny) return { ok: false, note: "I found no filter on this page that matches your words." };
  if (applyBlocked) return { ok: false, note: `Set ${done.join(", ")}. ${applyBlocked}` };
  return { ok: o.changed, note: `Set ${done.join(", ")}.` + (o.changed ? "" : " The results did not change.") };
}

async function doAddToCart(i: Extract<Intent, { kind: "addToCart" }>, c: Continuation, rest: string[]): Promise<StepResult> {
  let buttons = addButtons();
  if (!buttons.length) { await sleep(900); buttons = addButtons(); } // late-rendering pages
  if (!buttons.length) {
    // A listing page: the add button lives on each product page. Open the right product, then add there.
    const links = productLinks();
    if (links.length) {
      let pick: (typeof links)[number] | undefined; let why = "";
      if (i.pick === "cheapest") {
        const priced = links.filter((l) => l.price !== null && (!i.product || matchScore(`${l.name} ${l.box.innerText || ""}`, i.product) > 0.5)).sort((a, b) => a.price! - b.price!);
        pick = priced[0]; why = pick ? `the cheapest of ${priced.length}: ${pick.name} at ${pick.price}` : "";
      } else if (i.pick === "first") { pick = links[0]; why = pick.name; }
      else if (i.product) {
        const scored = links.map((l) => ({ l, s: matchScore(l.name, i.product) })).sort((a, b) => b.s - a.s);
        if (scored[0] && scored[0].s >= 0.85) {
          const ties = scored.filter((x) => x.s >= scored[0].s - 0.03);
          if (ties.length > 1) {
            const opts = ties.slice(0, 4).map((t, k) => `${k + 1}. ${t.l.name}${t.l.price !== null ? ` ($${t.l.price})` : ""}`).join("  ");
            return { ok: false, needsChoice: true, note: `Which one do you mean? ${opts}. Tell me the exact name, for example "add the ${ties[0].l.name} to cart".` };
          }
          pick = scored[0].l; why = pick.name;
        }
      }
      if (pick) {
        const dest = isOtherPageLink(pick.a);
        const again = toText(i);
        if (dest) saveContinuation({ ...c, remaining: [again, ...rest], expectKey: dest, hops: c.hops + 1 });
        const r = await clickAndVerify(pick.a, `Open ${pick.name}`);
        if (r.ok) await learn("open-product", "Add to cart is on the product page, not on the list", true);
        return { ...r, note: `Opening ${why} to add it there. ${r.note}`, nextRemaining: [again, ...rest] };
      }
    }
    if (i.product && (findSearchInput() || findRevealToggle("search"))) { // product not on this page: search for it first, then add
      return { ok: true, note: `No add-to-cart button here; searching for "${i.product}" first.`, searchFirst: i.product };
    }
    return { ok: false, note: "I can't find an add-to-cart button on this page." };
  }
  let target: HTMLElement | null = null; let why = "";
  const cards = buttons.map((b) => ({ b, box: productContainer(b) }));
  if (i.pick === "cheapest") {
    const priced = cards.map((x) => ({ ...x, price: priceOf(x.box.innerText || "") })).filter((x) => x.price !== null && (!i.product || matchScore(x.box.innerText || "", i.product) > 0.5));
    if (!priced.length) return { ok: false, note: "I can't read prices next to the add-to-cart buttons." };
    priced.sort((a, b) => a.price! - b.price!); target = priced[0].b;
    why = `cheapest of ${priced.length}: ${firstLine(priced[0].box)} at ${priced[0].price}`;
  } else if (i.pick === "first" || i.pick === "this" || (!i.product && buttons.length === 1)) {
    if (i.pick === "this" && buttons.length > 1) {
      const main = document.querySelector("h1")?.textContent || "";
      const best = cards.map((x) => ({ ...x, s: matchScore(x.box.innerText || "", main) })).sort((a, b) => b.s - a.s)[0];
      target = best.b; why = firstLine(best.box);
    } else { target = buttons[0]; why = firstLine(cards[0].box); }
  } else {
    const h1 = document.querySelector("h1")?.textContent || "";
    const want = tokens(i.product);
    const inCard = (t: string) => (want.length && want.every((w) => tokens(t).includes(w)) ? 0.9 : 0); // all words appear in the card
    const scored = cards.map((x) => ({ ...x, s: Math.max(matchScore(firstLine(x.box), i.product), inCard(x.box.innerText || ""), matchScore(labelOf(x.b), i.product)) }));
    if (buttons.length === 1 && matchScore(h1, i.product) >= 0.9) scored[0].s = 1.2;
    scored.sort((a, b) => b.s - a.s);
    if (!scored[0] || scored[0].s < 0.85) {
      if (findSearchInput()) return { ok: true, note: `"${i.product}" is not on this page; searching for it first.`, searchFirst: i.product };
      return { ok: false, note: `I can't find "${i.product}" on this page.` };
    }
    target = scored[0].b; why = firstLine(scored[0].box);
  }
  // quantity: use a quantity control in the same card if there is one, else click n times
  const box = productContainer(target);
  const qtySel = box.querySelector<HTMLSelectElement | HTMLInputElement>("select[id*=qty i], select[name*=qty i], select[id*=quant i], input[name*=qty i], input[id*=qty i], input[type=number]")
    || (buttons.length === 1 ? document.querySelector<HTMLSelectElement | HTMLInputElement>("select[id*=qty i], select[name*=qty i], select[id*=quant i], input[name*=qty i], input[id*=qty i]") : null);
  let clicks = i.qty;
  if (i.qty > 1 && qtySel) { setNativeValue(qtySel, String(i.qty)); clicks = 1; }
  const before = cartCountText();
  const goesAway = !!isOtherPageLink(target);
  if (goesAway) saveContinuation({ ...c, remaining: rest });
  let last: StepResult = { ok: false, note: "" };
  for (let k = 0; k < clicks; k++) { last = await clickAndVerify(target, `Add ${why} to cart`); if (!last.ok) break; }
  const after = cartCountText();
  if (last.ok) return { ok: true, note: `Added ${why}${i.qty > 1 ? ` ×${i.qty}` : ""} to the cart.` + (before !== after && after ? ` Cart shows "${after}".` : "") };
  return last;
}
function firstLine(box: HTMLElement): string {
  const h = box.querySelector("h1,h2,h3,h4,[itemprop=name],a")?.textContent || (box.innerText || "").split("\n")[0];
  return h.replace(/\s+/g, " ").trim().slice(0, 60);
}

async function doNavigate(target: string, c: Continuation, rest: string[]): Promise<StepResult & { handled: boolean }> {
  const here = `${document.title} ${document.querySelector("h1")?.textContent || ""} ${location.pathname}`;
  const tt = tokens(target);
  if (tt.length && tt.every((t) => tokens(here).includes(t)) && !findClickable(target)?.el.matches("[role=tab]:not([aria-selected=true]),[role=treeitem]")) {
    return { handled: true, ok: true, note: `You are already on "${document.title}".` };
  }
  let hit = findClickable(target); let viaMenu = false;
  if (!(hit && hit.score >= 0.85) && sectionMissing(target) && (await reveal("menu"))) {
    hit = findClickable(target); viaMenu = !!(hit && hit.score >= 0.85);
    await learn("reveal-menu", "Links are behind the menu button", viaMenu);
  }
  let viaModel = ""; let modelBy = "";
  if (!(hit && hit.score >= 0.85) && sectionMissing(target)) {
    const sp = await smartPick(target);
    if (sp) { hit = { el: sp.el, score: 1, label: sp.label }; viaModel = `${sp.by} matched "${target}" to "${sp.label}". `; modelBy = sp.engine; }
  }
  // Misheard words: the same sound is acted on, a close sound is asked about. Weaker matches wait until the site was searched.
  const heard = !(hit && hit.score >= 0.85) && sectionMissing(target) ? closestLabel(target, nameableLabels()) : null;
  if (heard?.kind === "same") return { handled: true, ...(await goToLabel(heard.options[0], c, rest)) };
  if (heard?.kind === "ask" && heard.score >= 0.75) return { handled: true, ...askGuess(heard, rest) };
  if (hit && hit.score >= 0.85) {
    const other = isOtherPageLink(hit.el);
    const href = hit.el.closest("a")?.getAttribute("href") || "";
    // A real in-page section link (#id that exists) is handled by the older scroll gate. href="#" or a missing target
    // (very common for JavaScript links) is an action: click it.
    const sectionId = href.length > 1 && href.startsWith("#") ? decodeURIComponent(href.slice(1)) : "";
    if (!other && sectionId && (document.getElementById(sectionId) || document.getElementsByName(sectionId).length)) return { handled: false, ok: false, note: "" };
    if (other) saveContinuation({ ...c, remaining: rest, expectKey: other, hops: c.hops + 1, ...(modelBy ? { viaModel: true, modelBy: joinBy(c.modelBy, modelBy) } : {}) });
    const r = await clickAndVerify(hit.el, `Open ${hit.label}`);
    return { handled: true, ...r, usedModel: !!viaModel, modelBy, note: `${viaModel}${viaMenu ? `Opened the menu first. ${r.note}` : r.note}` };
  }
  // Not on this page: ask graph memory for a known page and the shortest click path to it.
  const prof = await profileStore.active();
  if (!prof.prefs.graphMemory && heard?.kind === "ask") return { handled: true, ...askGuess(heard, rest) };
  if (!prof.prefs.graphMemory) return { handled: sectionMissing(target), ok: false, note: `"${target}" is not on this page, and graph memory is off in your profile.` };
  let note = ""; let meaningBy = "";
  try {
    const cur = pageKey();
    let best = await graphMemory.read(prof.id, (g) => g.findPages(target, cur)[0]);
    if (!best || best.score < 0.75) {
      const ex = await exploreSite(prof.id, target);
      note = `Read ${ex.fetched} linked pages of this site (GET only, no scripts run). `;
      best = await graphMemory.read(prof.id, (g) => g.findPages(target, cur)[0]);
    }
    if (!best || best.score < 0.75) {
      // Last resort: meaning, not words (MiniLM, opt-in). Only a clear winner is used (semanticRecall.ts).
      const docs = await graphMemory.read(prof.id, (g) => g.pageDocs());
      const sem = await recallPage(prof.id, target, docs, cur);
      if (sem) {
        meaningBy = "MiniLM (match by meaning)";
        best = { key: sem.key, title: sem.title, score: 1, labels: [] };
        note += `Matched "${target}" to "${sem.title}" by meaning (MiniLM on this device, similarity ${sem.cos.toFixed(2)}). `;
      }
    }
    if (best && best.score >= 0.75) {
      const path = await graphMemory.read(prof.id, (g) => g.pathTo(cur, best!.key));
      if (path && path.length) {
        const hop = path[0];
        const link = deepQuerySelectorAll<HTMLAnchorElement>("a[href]").find((a) => visible(a) && isOtherPageLink(a) === hop.to)
          || deepQuerySelectorAll<HTMLAnchorElement>("a[href]").find((a) => isOtherPageLink(a) === hop.to);
        if (link) {
          if (c.hops >= MAX_HOPS) return { handled: true, ok: false, note: `Stopped after ${MAX_HOPS} page changes without reaching "${target}".` };
          const remainingAfter = path.length > 1 ? [toText({ kind: "navigate", target }), ...rest] : rest;
          saveContinuation({ ...c, remaining: remainingAfter, expectKey: hop.to, hops: c.hops + 1, usedGraph: true, ...(meaningBy ? { viaModel: true, modelBy: joinBy(c.modelBy, meaningBy) } : {}) });
          const r = await clickAndVerify(link, `Open ${labelOf(link) || hop.label}`);
          return { handled: true, ...r, usedGraph: true, usedModel: !!meaningBy, modelBy: meaningBy, nextRemaining: remainingAfter, note: `${note}Graph memory knows "${best.title}" (${path.length} click${path.length > 1 ? "s" : ""} away: ${path.map((p) => `"${p.label}"`).join(" → ")}). ${r.note}` };
        }
      }
      return { handled: true, ok: false, usedGraph: true, note: `${note}Graph memory knows "${best.title}" but no link path to it from this page.` };
    }
  } catch (e) {
    return { handled: true, ok: false, note: `"${target}" is not on this page. Graph memory unavailable: ${(e as Error).message || e}` };
  }
  if (!sectionMissing(target)) return { handled: false, ok: false, note: "" };
  if (heard?.kind === "ask") return { handled: true, ...askGuess(heard, rest) };
  return { handled: true, ok: false, note: `${note}I can't find "${target}" on this page or on any page of this site that I have seen.` };
}
/** true when no heading/section/id on the page matches (so the old in-page scroll gate has nothing to do). */
function sectionMissing(target: string): boolean {
  const els = deepQuerySelectorAll<HTMLElement>("h1,h2,h3,h4,section[id],[id]").filter((e) => !e.closest("[data-g4-widget],[data-eo-widget]"));
  return !els.some((e) => matchScore(e.id ? e.id.replace(/[-_]/g, " ") : "", target) >= 0.9 || (/^H\d$/.test(e.tagName) && matchScore(e.textContent || "", target) >= 0.9));
}

async function doRemove(item: string): Promise<StepResult> {
  const rx = /\b(remove|delete|trash|discard)\b/i;
  const btns = deepQuerySelectorAll<HTMLElement>("button, [role=button], a[href], input[type=button]").filter((b) => visible(b) && (rx.test(labelOf(b)) || rx.test(b.getAttribute("title") || "")));
  if (!btns.length) return { ok: false, note: "I can't find a Remove button on this page." };
  const scored = btns.map((b) => {
    let row: HTMLElement | null = b.parentElement; while (row && row !== document.body && matchScore(row.innerText || "", item) < 0.85 && !row.matches("li,tr,article,[role=row],[role=listitem]")) row = row.parentElement;
    return { b, s: Math.max(matchScore(labelOf(b), `remove ${item}`), row ? matchScore(row.innerText || "", item) : 0) };
  }).sort((a, b) => b.s - a.s);
  if (scored[0].s < 0.85) return { ok: false, note: `I can't find "${item}" with a Remove button here.` };
  const r = await clickAndVerify(scored[0].b, `Remove ${item}`);
  return r.ok ? { ok: true, note: `Removed ${item}. ${r.note}` } : r;
}

async function doCreate(thing: string, name: string): Promise<StepResult> {
  const opener = [findClickable(`new ${thing}`), findClickable(`add ${thing}`), findClickable(`create ${thing}`), findClickable("new")].filter(Boolean).sort((a, b) => b!.score - a!.score)[0];
  if (!opener || opener.score < 0.85) return { ok: false, note: `I can't find a "New ${thing}" button on this page.` };
  const go = await confirmClick(opener.el, `New ${thing}`); if (!go.ok) return { ok: false, note: go.note };
  const before = new Set(deepQuerySelectorAll<HTMLInputElement>("input, textarea").filter(visible));
  clickEl(opener.el);
  await new Promise((r) => setTimeout(r, 350));
  const act = document.activeElement as HTMLInputElement | null;
  const fresh = deepQuerySelectorAll<HTMLInputElement>("input[type=text], input:not([type]), textarea").filter((i) => visible(i) && !before.has(i) && !isSecretField(i));
  const field = act && /^(INPUT|TEXTAREA)$/.test(act.tagName) && visible(act) && !isSecretField(act) ? act : fresh[0];
  if (!field) return { ok: false, note: `Pressed "${opener.label}" but no name field appeared.` };
  const gt = await gate("type", field, `${thing} name`, name); if (!gt.ok) return { ok: false, note: gt.note };
  field.focus(); setNativeValue(field, name);
  let okBtn: HTMLElement | undefined;
  { let box: HTMLElement | null = field.parentElement;
    while (box && !okBtn) { okBtn = Array.from(box.querySelectorAll<HTMLElement>("button, [role=button], input[type=submit]")).find((b) => visible(b) && /^(create|ok|add|save|done)$/i.test(labelOf(b))); box = box.parentElement; } }
  if (okBtn) { const gc = await gate("click", okBtn, `${labelOf(okBtn)} ${thing} "${name}"`); if (!gc.ok) return { ok: false, note: gc.note }; }
  const o = await observe(() => {
    // The confirm button nearest to the name field (found and gated above); else Enter.
    if (okBtn) clickEl(okBtn);
    else for (const t of ["keydown", "keypress", "keyup"]) field.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
  }, 600);
  const exists = deepQuerySelectorAll<HTMLElement>("*").some((e) => e.childElementCount === 0 && (e.textContent || "").trim() === name && !e.closest("[data-g4-widget]") && visible(e));
  return exists ? { ok: true, note: `Created ${thing} "${name}".` } : { ok: false, note: `Typed "${name}"${o.changed ? " and the page changed" : ""}, but I can't see "${name}" on the page.` };
}

function editorRoots(): HTMLElement[] {
  return deepQuerySelectorAll<HTMLElement>(".monaco-editor, .cm-editor, .CodeMirror, .ace_editor, [contenteditable=true], [contenteditable=''], textarea").filter((e) => visible(e) && !isSecretField(e));
}
function editorText(root: HTMLElement): string {
  if (root.matches("textarea")) return (root as HTMLTextAreaElement).value;
  const lines = root.querySelector(".view-lines, .cm-content, .CodeMirror-code, .ace_text-layer") as HTMLElement | null;
  return ((lines || root).innerText || "").replace(/\u00a0/g, " ");
}
const isCombobox = (el: HTMLElement) => el.getAttribute("role") === "combobox" || /list|both/.test(el.getAttribute("aria-autocomplete") || "") || el.getAttribute("aria-haspopup") === "listbox";
const plain = (t: string) => t.toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();

/**
 * After typing into a combobox the typed text is only a query. The choice is made by picking a suggestion.
 * Waits for the suggestions (they often arrive late), picks the one whose name is exactly the typed text, or the only
 * one, and asks the user when several fit. Returns null when no suggestions appear (the typed text stays as typed).
 */
async function pickSuggestion(field: HTMLInputElement, typed: string, label: string): Promise<StepResult | null> {
  const lists = () => {
    const owned = (field.getAttribute("aria-controls") || field.getAttribute("aria-owns") || "").split(/\s+/).map((id) => (id ? document.getElementById(id) : null)).filter(Boolean) as HTMLElement[];
    return (owned.length ? owned : [document.body]).flatMap((r) => Array.from(r.querySelectorAll<HTMLElement>("[role=option]"))).filter(visible);
  };
  const t0 = Date.now(); let list = lists(); let key = list.map(labelOf).join("|"); let since = Date.now();
  while (Date.now() - t0 < 1200) {
    await sleep(60); list = lists(); const k = list.map(labelOf).join("|");
    if (k !== key) { key = k; since = Date.now(); }
    if (list.length && Date.now() - since >= 200) break; // suggestions have stopped changing
  }
  if (!list.length) return null;
  const exact = list.filter((o) => plain(labelOf(o)) === plain(typed));
  const chosen = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : null;
  if (!chosen) {
    const opts = (exact.length > 1 ? exact : list).slice(0, 4).map((o, k) => `${k + 1}. ${labelOf(o)}`).join("  ");
    return { ok: false, needsChoice: true, note: `Typed "${typed}" into ${label}. Which suggestion do you mean? ${opts}. Say it again with the full name, for example "enter ${labelOf(list[0])} in ${label}".` };
  }
  const name = labelOf(chosen);
  const g = await gate("click", chosen, `Pick suggestion: ${name}`); if (!g.ok) return { ok: false, note: g.note };
  highlight(chosen, name); clickEl(chosen); await sleep(250);
  const gone = !chosen.isConnected || !visible(chosen);
  if (field.value === typed && !gone) return { ok: false, note: `Typed "${typed}" into ${label} and tried to pick "${name}", but the field did not change.` };
  return { ok: true, note: `Typed "${typed}" into ${label} and picked "${name}".` };
}

async function doType(text: string, into: string): Promise<StepResult> {
  const wantsEditor = /\b(editor|code|file|script|cell)\b/i.test(into);
  let field: HTMLElement | null = null; let root: HTMLElement | null = null;
  if (wantsEditor) { root = editorRoots()[0] || null; field = root ? (root.querySelector("textarea, .cm-content, [contenteditable]") as HTMLElement) || root : null; }
  if (!field) {
    const inputs = deepQuerySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true]").filter(visible);
    const best = inputs.map((el) => ({ el, s: matchScore(labelOf(el) || el.name || el.id, into) })).sort((a, b) => b.s - a.s)[0];
    if (best && best.s >= 0.6) field = best.el;
  }
  if (!field) return { ok: false, note: `I can't find "${into}" on this page.` };
  if (isSecretField(field)) return { ok: false, note: "That is a password, card or code field. I never type into those; please type it yourself." };
  const gty = await gate("type", field, `Type into ${into}`, text); if (!gty.ok) return { ok: false, note: gty.note };
  const before = root ? editorText(root) : (field as HTMLInputElement).value;
  field.focus();
  if (root && !root.matches("textarea")) {
    let inserted = document.execCommand?.("insertText", false, text);
    await new Promise((r) => setTimeout(r, 200));
    if (!inserted || !editorText(root).includes(text.slice(0, 12))) {
      // Monaco exposes its editors at runtime; use them only when the DOM insert did not land.
      const mon = (window as unknown as { monaco?: { editor?: { getEditors?: () => Array<{ trigger: (s: string, h: string, p: unknown) => void; getValue: () => string }> } } }).monaco;
      const ed = mon?.editor?.getEditors?.()[0];
      if (ed) { ed.trigger("edge-operator", "type", { text }); inserted = ed.getValue().includes(text); }
    }
    await new Promise((r) => setTimeout(r, 200));
    const now = editorText(root);
    return now.includes(text.slice(0, 12)) && now !== before ? { ok: true, note: `Typed \`${text}\` into the editor.` } : { ok: false, note: "I typed into the editor, but the text did not appear." };
  }
  // A one-line field holds one value: typing a new value replaces the old one. Text areas and editors keep appending.
  const oneLine = field instanceof HTMLInputElement && !(field as HTMLInputElement).readOnly && /^(text|search|email|url|tel|number)?$/.test((field as HTMLInputElement).type || "");
  const old = oneLine ? (field as HTMLInputElement).value : "";
  if ((field as HTMLElement).isContentEditable) document.execCommand("insertText", false, text);
  else setNativeValue(field as HTMLInputElement, !oneLine && (field as HTMLInputElement).value ? `${(field as HTMLInputElement).value}${text}` : text);
  const now = (field as HTMLInputElement).value ?? field.textContent;
  const fname = labelOf(field) || into;
  if (!String(now).includes(text)) return { ok: false, note: "The text did not stay in the field." };
  if (oneLine && isCombobox(field)) {
    const picked = await pickSuggestion(field as HTMLInputElement, text, fname);
    if (picked) return picked;
    return { ok: true, note: `Typed "${text}" into ${fname}. No suggestions appeared, so the text stays as typed.` };
  }
  return { ok: true, note: `Typed "${text}" into ${fname}${old && old !== text ? ` (replaced "${old.slice(0, 40)}")` : ""}.` };
}

async function doClick(target: string, c: Continuation, rest: string[]): Promise<StepResult> {
  let hit = findClickable(target);
  if ((!hit || hit.score < 0.85) && (await reveal("menu"))) {
    hit = findClickable(target);
    await learn("reveal-menu", "Links are behind the menu button", !!(hit && hit.score >= 0.85));
  }
  let viaModel = ""; let modelBy = "";
  // A page may draw or enable the control a moment later. Wait briefly before asking a model or giving up.
  if (!hit || hit.score < 0.85) hit = (await waitForClickable(target, 1500)) ?? hit;
  const heard = !hit || hit.score < 0.85 ? closestLabel(target, nameableLabels()) : null;
  if (heard?.kind === "same") return goToLabel(heard.options[0], c, rest);
  if (!hit || hit.score < 0.85) {
    const sp = await smartPick(target);
    if (sp) { hit = { el: sp.el, score: 1, label: sp.label }; viaModel = `${sp.by} matched "${target}" to "${sp.label}". `; modelBy = sp.engine; }
  }
  if ((!hit || hit.score < 0.85) && heard?.kind === "ask") return askGuess(heard, rest);
  if (!hit || hit.score < 0.85) return { ok: false, note: `I can't find "${target}" on this page.` };
  const other = isOtherPageLink(hit.el);
  if (other) saveContinuation({ ...c, remaining: rest, expectKey: other, hops: c.hops + 1, ...(modelBy ? { viaModel: true, modelBy: joinBy(c.modelBy, modelBy) } : {}) });
  const r = await clickAndVerify(hit.el, hit.label);
  return { ...r, usedModel: !!viaModel, modelBy, note: `${viaModel}${r.note}` };
}

// ---------- orchestration ----------

/**
 * Runs a goal (or resumes one after a page load). Returns false when the goal is not a web task this planner
 * knows, so the caller can use the normal chat pipeline.
 */
/** Short lines for the voice loop. Both are built from the real steps and notes of this run. */
export interface VoiceLines {
  /** Once, when a new task starts: what the agent will do. */
  plan?: (line: string) => void;
  /** Once, when the task ends: one sentence with the result. */
  done?: (line: string) => void;
}

export async function runWebTask(goal: string, emit: Emit, resume?: Continuation, preset?: Intent[], voice?: VoiceLines): Promise<boolean> {
  let c: Continuation;
  if (resume) {
    c = resume; clearContinuation();
    const arrived = !c.expectKey || pageKey() === c.expectKey;
    emit(`${arrived ? "Now on" : "Landed on"} **${document.title || location.pathname}**${arrived ? "" : ` (expected ${c.expectKey})`}. Continuing: *${c.goal}*`, { ok: arrived });
    c.log.push({ step: c.pendingStep || "page change", ok: arrived, note: arrived ? `now on ${pageKey()}` : `expected ${c.expectKey}, got ${pageKey()}` });
    if (!arrived) { emit(`✗ Expected ${c.expectKey}, but this is ${pageKey()}. Stopping.`, { ok: false }); c.remaining = []; }
  } else {
    const prof = await profileStore.active().catch(() => null);
    let steps = preset ?? parseGoal(goal);
    let routineId: string | undefined;
    if (prof?.prefs.graphMemory) {
      const saved = await graphMemory.read(prof.id, (g) => g.findRoutineByGoal(goal)).catch(() => null);
      if (saved && saved.steps.length && (!steps || saved.name.toLowerCase() === goal.trim().toLowerCase())) { steps = saved.steps.map((s) => parseGoal(s)?.[0]).filter(Boolean) as Intent[]; routineId = saved.id; emit(`Running your saved routine **${saved.name}** (${saved.steps.length} steps).`); }
    }
    if (!steps) return false;
    c = { goal, remaining: steps.map(toText), log: [], hops: 0, ts: Date.now(), routineId, viaModel: !!preset, modelBy: preset ? "Chrome's on-device AI" : undefined, planText: preset ? steps.map((x, k) => `${k + 1}. ${describe(x)}`).join(" · ") : undefined };
    if (preset) emit(`Chrome's on-device AI read your request as: ${steps.map((x, k) => `${k + 1}. ${describe(x)}`).join(" · ")}. Rules now run each step and check it on the page.`);
    else if (steps.length > 1) emit(`Plan: ${steps.map((s, k) => `${k + 1}. ${describe(s)}`).join(" · ")}`);
    voice?.plan?.(spokenPlanLine(steps.map((s) => describe(s))));
  }
  if (!c.runId) c.runId = newRunId();
  activeRun = { id: c.runId, source: c.routineId ? "routine" : "agent" };
  await recordCurrentPage().catch(() => undefined);

  let usedGraph = !!c.usedGraph; let needsChoice = false; let usedModel = !!c.viaModel;
  while (c.remaining.length) {
    const stepText = c.remaining[0]; const rest = c.remaining.slice(1);
    const step = parseGoal(stepText)?.[0];
    if (!step) { c.log.push({ step: stepText, ok: false, note: "could not parse" }); break; }
    c.remaining = rest;
    c.pendingStep = describe(step);
    let r: StepResult;
    switch (step.kind) {
      case "pay": r = await doPay(); break;
      case "search": r = await doSearch(step.term, { ...c }); break;
      case "filter": r = await doFilter(step.text); break;
      case "addToCart": {
        r = await doAddToCart(step, c, rest);
        if (r.searchFirst) {
          if (c.log.some((l) => l.step === `search for "${r.searchFirst}"`)) { r = { ok: false, note: `I searched for "${r.searchFirst}" but can't find it in the results.` }; break; }
          emit(r.note);
          c.remaining = [toText({ kind: "search", term: r.searchFirst }), stepText, ...rest];
          continue;
        }
        break;
      }
      case "navigate": {
        const n = await doNavigate(step.target, c, rest);
        if (!n.handled) { if (!c.log.length && !resume) return false; r = { ok: false, note: `"${step.target}" is a section of this page; use "scroll to ${step.target}".` }; }
        else r = n;
        break;
      }
      case "create": r = await doCreate(step.thing, step.name); break;
      case "type": r = await doType(step.text, step.into); break;
      case "click": r = await doClick(step.target, c, rest); break;
      case "remove": r = await doRemove(step.item); break;
    }
    usedGraph ||= !!r.usedGraph; needsChoice ||= !!r.needsChoice;
    if (r.usedModel) { usedModel = true; c.viaModel = true; c.modelBy = joinBy(c.modelBy, r.modelBy); }
    if (r.ok && r.nextRemaining) c.remaining = r.nextRemaining;
    c.log.push({ step: describe(step), ok: r.ok, note: r.note });
    emit(`${r.needsChoice ? "?" : r.ok ? "✓" : "✗"} ${r.note}`, { ok: r.ok });
    if (!r.ok) break;
    await recordCurrentPage().catch(() => undefined);
  }
  clearContinuation();
  const allOk = c.log.length > 0 && c.log.every((l) => l.ok) && c.remaining.length === 0;
  const prof = profileStore.peek();
  if (prof?.prefs.graphMemory) {
    if (c.routineId) await graphMemory.write(prof.id, (g) => g.markRoutineRun(c.routineId!, allOk)).catch(() => undefined);
    else if (allOk && (parseGoal(c.goal)?.length || 0) > 1) {
      const steps = parseGoal(c.goal)!.map(toText);
      const id = `r_${Date.now().toString(36)}`;
      await graphMemory.write(prof.id, (g) => g.saveRoutine({ id, name: c.goal.slice(0, 60), goal: c.goal, steps, startKey: pageKey() })).catch(() => undefined);
      emit(`Saved as a routine in profile **${prof.name}**. Say *"${c.goal.slice(0, 60)}"* again or press Run in Profiles.`);
    }
  }
  if (usedModel && c.planText) emit(`I read "${c.goal}" as: ${c.planText}. If that is not what you meant, say it again with the exact steps.`);
  emit(`${allOk ? "Done" : needsChoice ? "Waiting for your choice" : "Stopped"}: ${c.log.filter((l) => l.ok).length}/${c.log.length} steps verified on the page. Decided by: ${usedModel ? `${c.modelBy || "Chrome's on-device AI"} chose the wording, label or page; rules found each element and checked the result` : DECIDER}${usedGraph ? `, ${GRAPH_DECIDER}` : ""}.`, { ok: allOk, final: true });
  voice?.done?.(spokenDoneLine({ allOk, needsChoice, lastNote: c.log[c.log.length - 1]?.note }));
  return true;
}
