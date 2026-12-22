/**
 * Reads the results list of the open page: rows that look alike and each show a price. Nothing site-specific (§9):
 * rows are found by their repeated shape, facts by their format (12:30, 2h 20m, "Non-stop", a currency sign).
 * Only rows that the page has loaded are known, and every reply says how many that is.
 */
import { deepQuerySelectorAll, isWidgetElement } from "../domUtils";
import { CLICKABLE, labelOf, priceOf, visible } from "./dom";
import { placeOfCode } from "../trip/places";
import { offerLine, timesIn, parseOfferAsk, pickOffers, RANK_NAME, type OfferFacts, type OfferAsk, type OfferLimits } from "./offerAsk";

export interface Offer extends OfferFacts { el: HTMLElement; button: HTMLElement | null; /** Scroll position where the row was seen. */ at?: number }

const PRICE = /^(?:from\s+)?(?:[$€£₹¥]|USD|EUR|INR|Rs\.?)\s?\d[\d,.]*(?:\s*\/-)?$|^\d[\d.,]*\s?€$/i;
const BADGE = /^((?:\d+(?:st|nd|rd|th) )?(?:cheapest|fastest|earliest|latest|shortest)|best.*|sponsored|ad|new|sale|deal.*|recommended|popular|trending|limited.*|\d+%.*|.*\boff\b.*|sold out|in stock|out of stock)$/i;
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
    const times = timesIn(text);
    const dur = text.match(/\b(\d{1,2})\s*h(?:rs?|ours?)?\b\s*(?:(\d{1,2})\s*m)?/i);
    const st = text.match(/\bnon[- ]?stop\b|\bdirect\b|\b(\d)\+?\s*stops?\b/i);
    const words = lines.filter((l) => /\p{L}{2}/u.test(l) && !PRICE.test(l) && !BADGE.test(l) && !ACTION.test(l) && !/^\d+\s*h/i.test(l));
    const named = [...el.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,a[title],[itemprop=name]")].map((e) => ({ shown: (e.innerText || "").trim().split("\n")[0], full: e.getAttribute("title") || e.querySelector("[title]")?.getAttribute("title") || "" }))
      // A heading far down in the row is not its name (an advert inside the row).
      .filter((n) => /\p{L}{2}/u.test(n.shown || n.full) && !PRICE.test(n.shown) && (!n.shown || lines.slice(0, 4).some((l) => l.includes(n.shown)))).map((n) => n.full || n.shown)[0];
    const code = times.length >= 2 ? words.find((l) => /^[A-Z0-9]{2}[- ]?\d{2,5}$/.test(l)) : undefined;
    const title = (named && named.length < 140 ? named : words[0] ?? "Result") + (code && !(named ?? "").includes(code) ? ` ${code}` : "");
    const airports = times.length >= 2 ? [...text.matchAll(/\b[A-Z]{3}\b/g)].map((m) => m[0]).filter((c) => placeOfCode(c)) : [];
    const buttons = [...el.querySelectorAll<HTMLElement>(CLICKABLE)].filter(visible);
    const link = buttons.find((b) => b.matches("a[href]") && (b.getAttribute("title") || b.innerText || "").trim().length > 2);
    return {
      el, title, route: airports.length >= 2 && airports[0] !== airports[airports.length - 1] ? [airports[0], airports[airports.length - 1]] : null, text: text.toLowerCase(), price: main ? priceOf(main.t) : null, priceText: main?.t.replace(/^from\s+/i, "") ?? "",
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
  let box = scrollerOf(start);
  const take = () => { let fresh = 0; for (const o of readOffers()) { const k = offerLine(o); if (!seen.has(k)) { seen.set(k, { ...o, at: box.scrollTop }); fresh++; } } return fresh; };
  take();
  if (seen.size < 3) return { rows: [...seen.values()], more: false };
  const y0 = box.scrollTop, t0 = Date.now();
  let idle = 0, atEnd = 0, more = false;
  while (idle < 4) {
    if (Date.now() - t0 > limitMs) { more = true; break; }
    // A site can draw its list again while more results arrive: then the old panel is gone.
    if (!box.isConnected) { const r = offerRows()[0]; if (r) box = scrollerOf(r); }
    const y = box.scrollTop;
    box.scrollBy({ top: Math.min(innerHeight, box.clientHeight) * 0.8, behavior: "instant" });
    await sleep(120);
    if (!take()) { await sleep(250); if (!take()) idle++; else idle = 0; } else idle = 0;
    onProgress?.(seen.size);
    // At the end, results may still be arriving. Three looks without a new row or more room mean the real end.
    if (Math.abs(box.scrollTop - y) < 2 && idle) { if (++atEnd >= 3) break; idle = Math.min(idle, 3); await sleep(450); } else atEnd = 0;
  }
  box.scrollTo({ top: y0, behavior: "instant" });
  await sleep(200);
  return { rows: [...seen.values()], more };
}

/** The list that the last reply showed, so that "the first one" means the first one in the reply. */
let listed: { rows: Offer[]; href: string } | null = null;
/** Limits of the trip on this page ("after 6 pm"). They apply when a request has none of its own. */
let standing: OfferLimits | null = null;
/** The trip on this page. Sites mix in flights to other cities nearby (Abu Dhabi for Dubai); those are left out and counted. */
let route: [string, string] | null = null;
const otherCity = (o: Offer) => !!route && !!o.route && (placeOfCode(o.route[0]) !== placeOfCode(route[0]) || placeOfCode(o.route[1]) !== placeOfCode(route[1]));
export function setStandingLimits(l: OfferLimits | null, trip: [string, string] | null = null) { route = trip; standing = l && Object.values(l).some((x) => x !== null) ? l : null; }
const hasLimits = (l: OfferLimits) => [l.maxPrice, l.minPrice, l.stops, l.after, l.before, l.minRating].some((x) => x !== null);

/** Waits until the list has stopped growing. False when no list appears. */
export async function waitForOffers(ms = 25000): Promise<boolean> {
  let last = 0;
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(700)) {
    const n = offerRows().length;
    if (n >= 3 && n === last) return true;
    last = n;
  }
  return false;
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

export async function answerFromOffers(raw: string, onProgress?: (n: number) => void, force?: Partial<OfferAsk>): Promise<string> {
  const parsed = parseOfferAsk(raw);
  const ask = parsed && { ...parsed, ...force };
  if (!ask) return "I did not understand that request about the list.";
  // "The first three" and "the second one" mean the list as it is on the screen now.
  const limited = !!standing && !hasLimits(ask);
  if (limited) Object.assign(ask, standing);
  const asShown = !ask.rank && (ask.place !== null || ask.act === "compare");
  const { rows: found, more } = asShown ? { rows: readOffers(), more: false } : await readWholeList(onProgress);
  const rows = found.filter((o) => !otherCity(o)); const away = found.length - rows.length;
  const fromReply = ask.place !== null && !ask.rank && listed?.href === location.href ? listed.rows : null;
  const p = fromReply ? { rows: fromReply.slice(ask.place! - 1, ask.place!), matched: fromReply.length, names: [], missing: null } : pickOffers(ask, raw, rows);
  const scope = (fromReply ? "the list in my last reply" : more ? `the first ${rows.length} results (the list goes on)` : `the ${rows.length} results loaded on this page`) + (away ? `. I left out ${away} that go to or from another city` : "");
  if (p.missing) return `I can't tell. The results on this page don't show ${p.missing}.`;
  if (!p.rows.length) return `None of ${scope} match that${limited ? " with your trip limits" : ""}.`;
  const first = p.rows[0];
  if (ask.act === "open") {
    if (!first.button) return `${offerLine(first)}. I found no button to open it.`;
    pending = { offer: first, line: offerLine(first), href: location.href, ts: Date.now() };
    return `${offerLine(first)}. Shall I press "${labelOf(first.button).slice(0, 40)}" for it? You sign in and pay yourself.\n\n*Chosen from ${scope}.*`;
  }
  if (p.rows.length > 1) listed = { rows: p.rows, href: location.href };
  if (p.rows.length > 1) return `${p.rows.map((r, i) => `${i + 1}. ${offerLine(r)}`).join("\n")}\n\n*${ask.act === "compare" ? "Read" : `${p.matched} match, read`} from ${scope}.*`;
  const lead = ask.rank ? `The ${RANK_NAME[ask.rank]}${p.names.length ? ` ${p.names.join(" ")}` : ""} is ` : "";
  return `${lead}${offerLine(first)}.\n\n*Read from ${scope}.*`;
}
