/**
 * Reads the results list of the open page: rows that look alike and each show a price. Nothing site-specific (§9):
 * rows are found by their repeated shape, facts by their format (12:30, 2h 20m, "Non-stop", a currency sign).
 * Only rows that the page has loaded are known, and every reply says how many that is.
 */
import { deepQuerySelectorAll, isWidgetElement } from "../domUtils";
import { CLICKABLE, labelOf, priceOf, visible } from "./dom";
import { offerLine, parseOfferAsk, pickOffers, RANK_NAME, type OfferFacts } from "./offerAsk";

export interface Offer extends OfferFacts { el: HTMLElement; button: HTMLElement | null; /** Scroll position where the row was seen. */ at?: number }

const PRICE = /^(?:from\s+)?(?:[$€£₹¥]|USD|EUR|INR|Rs\.?)\s?\d[\d,.]*(?:\s*\/-)?$|^\d[\d.,]*\s?€$/i;
const BADGE = /^(cheapest|fastest|best.*|sponsored|ad|new|sale|deal.*|recommended|popular|trending|limited.*|\d+%.*|.*\boff\b.*|sold out|in stock|out of stock)$/i;
const ACTION = /^(book( now)?|select|view( deal| details| offer)?|buy( now)?|choose|reserve|see (deal|options)|add to (cart|basket|bag)|details)$/i;

const ownText = (e: Element) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
const shown = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
const struck = (e: Element) => /line-through/.test(getComputedStyle(e).textDecorationLine) || !!e.closest("s,del,strike");

function priceLeaves(): HTMLElement[] {
  return deepQuerySelectorAll<HTMLElement>("body *").filter((e) => {
    if (isWidgetElement(e)) return false;
    const t = ownText(e) && e.children.length <= 2 ? (e.textContent || "").trim() : "";
    return t.length > 1 && t.length < 24 && PRICE.test(t) && shown(e);
  });
}

/** Rows: the largest elements of one shape (tag and classes, or same parent) that do not contain each other and each show a price. */
export function offerRows(): HTMLElement[] {
  const groups = new Map<string, Set<HTMLElement>>();
  const ids = new Map<Element, number>();
  for (const leaf of priceLeaves()) {
    let e: HTMLElement | null = leaf.parentElement;
    for (let up = 0; e && e !== document.body && up < 14; up++, e = e.parentElement) {
      const p = e.parentElement; if (!p) break;
      if (!ids.has(p)) ids.set(p, ids.size);
      for (const key of [`${e.tagName}.${e.getAttribute("class") || ""}`, `${e.tagName}@${ids.get(p)}`]) {
        const g = groups.get(key) ?? new Set(); g.add(e); groups.set(key, g);
      }
    }
  }
  let best: { rows: HTMLElement[]; area: number }[] = [];
  for (const g of groups.values()) {
    const rows = [...g];
    if (rows.length < 3 || rows.some((a) => rows.some((b) => a !== b && a.contains(b)))) continue;
    // A row has a name and something to press. This leaves out price filters and date strips with prices.
    const good = rows.filter((r) => (r.innerText || "").replace(/[^\p{L}]/gu, "").length >= 6 && (r.matches(CLICKABLE) || r.querySelector("a[href],button,[role=button]")));
    if (good.length < 3) continue;
    best.push({ rows: good, area: good.reduce((n, r) => { const b = r.getBoundingClientRect(); return n + b.width * b.height; }, 0) });
  }
  const max = Math.max(0, ...best.map((b) => b.area));
  best = best.filter((b) => b.area >= max * 0.6).sort((a, b) => b.rows.length - a.rows.length || b.area - a.area);
  return (best[0]?.rows ?? []).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
}

function ratingOf(row: HTMLElement, text: string): number | null {
  const m = text.match(/\b([0-5](?:\.\d)?)\s*(?:★|⭐|\/\s*5|out of 5|stars?\b)/i);
  if (m) return Number(m[1]);
  for (const e of row.querySelectorAll<HTMLElement>("[class*=rating i],[data-rating],[aria-label*=star i]")) {
    const n = (e.dataset.rating || e.getAttribute("aria-label") || "").match(/[0-5](?:\.\d+)?/)?.[0];
    if (n) return Number(n);
    const word = (e.getAttribute("class") || "").match(/\b(one|two|three|four|five)\b/i)?.[1]?.toLowerCase();
    if (word) return ["one", "two", "three", "four", "five"].indexOf(word) + 1;
  }
  return null;
}

export function readOffers(): Offer[] {
  return offerRows().map((el) => {
    const text = (el.innerText || "").replace(/\u00a0/g, " ");
    const lines = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    // The price of the row is the largest price text that is not crossed out.
    const prices = [...el.querySelectorAll<HTMLElement>("*")].filter((e) => PRICE.test((e.textContent || "").trim()) && ownText(e) && shown(e) && !struck(e)).map((e) => ({ t: (e.textContent || "").trim(), size: parseFloat(getComputedStyle(e).fontSize) || 0 }));
    const main = prices.sort((a, b) => b.size - a.size)[0];
    const times = [...text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?:\s*([ap])\.?m)?/gi)].map((m) => ((Number(m[1]) % (m[3] ? 12 : 24)) + (/p/i.test(m[3] ?? "") ? 12 : 0)) * 60 + Number(m[2]));
    const dur = text.match(/\b(\d{1,2})\s*h(?:rs?|ours?)?\b\s*(?:(\d{1,2})\s*m)?/i);
    const st = text.match(/\bnon[- ]?stop\b|\bdirect\b|\b(\d)\+?\s*stops?\b/i);
    const words = lines.filter((l) => /\p{L}{2}/u.test(l) && !PRICE.test(l) && !BADGE.test(l) && !ACTION.test(l) && !/^\d+\s*h/i.test(l));
    const named = [...el.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,a[title],[itemprop=name]")].map((e) => ({ shown: (e.innerText || "").trim().split("\n")[0], full: e.getAttribute("title") || e.querySelector("[title]")?.getAttribute("title") || "" }))
      // A heading far down in the row is not its name (an advert inside the row).
      .filter((n) => /\p{L}{2}/u.test(n.shown || n.full) && !PRICE.test(n.shown) && (!n.shown || lines.slice(0, 4).some((l) => l.includes(n.shown)))).map((n) => n.full || n.shown)[0];
    const code = times.length >= 2 ? words.find((l) => /^[A-Z0-9]{2}[- ]?\d{2,5}$/.test(l)) : undefined;
    const title = (named && named.length < 140 ? named : words[0] ?? "Result") + (code && !(named ?? "").includes(code) ? ` ${code}` : "");
    const buttons = [...el.querySelectorAll<HTMLElement>(CLICKABLE)].filter(visible);
    const link = buttons.find((b) => b.matches("a[href]") && (b.getAttribute("title") || b.innerText || "").trim().length > 2);
    return {
      el, title, text: text.toLowerCase(), price: main ? priceOf(main.t) : null, priceText: main?.t.replace(/^from\s+/i, "") ?? "",
      minutes: dur ? Number(dur[1]) * 60 + Number(dur[2] ?? 0) : null, stops: st ? Number(st[1] ?? 0) : null,
      depart: times.length >= 2 ? times[0] : null, arrive: times.length >= 2 ? times[1] : null, rating: ratingOf(el, text),
      button: buttons.find((b) => ACTION.test(labelOf(b)) && !/^add to|^buy/i.test(labelOf(b))) ?? link ?? buttons.find((b) => ACTION.test(labelOf(b))) ?? null,
    };
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What scrolls the list: the page, or a panel inside it. */
function scrollerOf(el: Element): Element {
  for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 40 && e.clientHeight > 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return document.scrollingElement ?? document.documentElement;
}
/**
 * Reads the list while it scrolls, because many sites add or draw rows only near the screen. Stops after four steps
 * without a new row, at the page end, or after the time limit, then goes back. `more`: the limit stopped it.
 */
async function readWholeList(onProgress?: (n: number) => void, limitMs = 10000): Promise<{ rows: Offer[]; more: boolean }> {
  const seen = new Map<string, Offer>();
  const start = offerRows()[0];
  if (!start) return { rows: [], more: false };
  const box = scrollerOf(start);
  const take = () => { let fresh = 0; for (const o of readOffers()) { const k = offerLine(o); if (!seen.has(k)) { seen.set(k, { ...o, at: box.scrollTop }); fresh++; } } return fresh; };
  take();
  if (seen.size < 3) return { rows: [...seen.values()], more: false };
  const y0 = box.scrollTop, t0 = Date.now();
  let idle = 0, more = false;
  while (idle < 4) {
    if (Date.now() - t0 > limitMs) { more = true; break; }
    const y = box.scrollTop;
    box.scrollBy({ top: Math.min(innerHeight, box.clientHeight) * 0.8, behavior: "instant" });
    await sleep(120);
    if (!take()) { await sleep(250); if (!take()) idle++; else idle = 0; } else idle = 0;
    onProgress?.(seen.size);
    if (box.scrollTop === y && idle) break;
  }
  box.scrollTo({ top: y0, behavior: "instant" });
  await sleep(200);
  return { rows: [...seen.values()], more };
}

/** The result that waits for a yes. */
let pending: { offer: Offer; line: string; href: string; ts: number } | null = null;
export function takeOffer(): typeof pending {
  const p = pending; pending = null;
  return p && Date.now() - p.ts < 180_000 && p.href === location.href ? p : null;
}
/** The row again, by its facts: a list can draw its rows again while the question waits. Null when it changed (a new price too). */
export async function freshOffer(o: Offer): Promise<Offer | null> {
  const here = offerRows()[0];
  if (here && o.at !== undefined) { scrollerOf(here).scrollTo({ top: o.at, behavior: "instant" }); await sleep(500); }
  const same = readOffers().filter((x) => offerLine(x) === offerLine(o));
  return same.length === 1 ? same[0] : null;
}

/** True when the text asks about results and this page has a list of them. */
export function isAboutOffers(raw: string): boolean {
  return parseOfferAsk(raw) !== null && offerRows().length >= 3;
}

export async function answerFromOffers(raw: string, onProgress?: (n: number) => void): Promise<string> {
  const ask = parseOfferAsk(raw);
  if (!ask) return "I did not understand that request about the list.";
  // "The first three" and "the second one" mean the list as it is on the screen now.
  const asShown = !ask.rank && (ask.place !== null || ask.act === "compare");
  const { rows, more } = asShown ? { rows: readOffers(), more: false } : await readWholeList(onProgress);
  const p = pickOffers(ask, raw, rows);
  const scope = more ? `the first ${rows.length} results (the list goes on)` : `the ${rows.length} results loaded on this page`;
  if (p.missing) return `I can't tell. The results on this page don't show ${p.missing}.`;
  if (!p.rows.length) return `None of ${scope} match that.`;
  const first = p.rows[0];
  if (ask.act === "open") {
    if (!first.button) return `${offerLine(first)}. I found no button to open it.`;
    pending = { offer: first, line: offerLine(first), href: location.href, ts: Date.now() };
    return `${offerLine(first)}. Shall I press "${labelOf(first.button).slice(0, 40)}" for it? You sign in and pay yourself.\n\n*Chosen from ${scope}.*`;
  }
  if (p.rows.length > 1) return `${p.rows.map((r, i) => `${i + 1}. ${offerLine(r)}`).join("\n")}\n\n*${ask.act === "compare" ? "Read" : `${p.matched} match, read`} from ${scope}.*`;
  const lead = ask.rank ? `The ${RANK_NAME[ask.rank]}${p.names.length ? ` ${p.names.join(" ")}` : ""} is ` : "";
  return `${lead}${offerLine(first)}.\n\n*Read from ${scope}.*`;
}
