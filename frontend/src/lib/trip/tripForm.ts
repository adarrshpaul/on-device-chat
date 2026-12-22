/**
 * Fills in the flight search form of the open page, whatever site it is. Nothing here names a site: fields are found by their
 * label, choices by the city or airport code, days by the calendar's own month heading. Every field is read back before Search.
 */
import { deepQuerySelectorAll } from "../domUtils";
import { CLICKABLE, clickEl, highlight, isSecretField, labelOf, setNativeValue, visible } from "../webTask/dom";
import { clickAndVerify, gate } from "../webTask/planner";
import type { Trip } from "./tripAsk";
import { cityName, placeOfCode } from "./places";
import { longDate } from "./tripDates";

type Role = "from" | "to" | "depart" | "return" | "people";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const ROLE: Record<Role, RegExp> = {
  from: /^(?:flying |fly |leaving |travel(?:ling)? |where )?from\b|^origin\b|^leaving from|^departure (?:city|airport)|^departing from/i,
  to: /^(?:flying |fly |going |travel(?:ling)? |where )?to\b|^destination\b|^arrival (?:city|airport)|^arriving (?:at|in)/i,
  return: /^return(?:ing)?\b|^inbound\b/i,
  depart: /^depart(?:ure|ing|s)?\b(?! (?:city|airport|from))|^outbound\b|^(?:travel |flight |journey )?date\b|^when\b/i,
  people: /\b(?:passengers?|travell?ers?|adults?|guests?)\b/i,
};
/** All names of a control: its label, placeholder, aria text, and the caption inside or just before it. */
function namesOf(el: HTMLElement): string[] {
  const i = el as HTMLInputElement;
  const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => (id ? document.getElementById(id)?.textContent : "")).join(" ");
  return [i.labels?.[0]?.textContent, el.getAttribute("aria-label"), by, i.placeholder, el.matches("input,select") ? "" : (el.innerText || "").split("\n")[0], labelOf(el), i.name, el.id].map((s) => squash(s || "").replace(/^[^\p{L}]+/u, "")).filter(Boolean);
}
const FIELD = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]), select, [role=combobox], [aria-haspopup]";
function find(role: Role): HTMLElement | null {
  const fits = (e: HTMLElement) => visible(e) && !isSecretField(e) && namesOf(e).some((n) => n.length < 60 && ROLE[role].test(n));
  const direct = deepQuerySelectorAll<HTMLElement>(FIELD).filter(fits);
  if (direct.length) return direct[0];
  // A tile: a small box with a caption and a value that opens a panel.
  return deepQuerySelectorAll<HTMLElement>("div, button, li, label, a, span").filter((e) => {
    if (!visible(e)) return false;
    const lines = (e.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
    return lines.length >= 2 && lines.length <= 5 && lines.join(" ").length < 90 && ROLE[role].test(lines[0]) && getComputedStyle(e).cursor === "pointer";
  })[0] ?? null;
}
export function hasFlightForm(): boolean { return !!find("from") && !!find("to") && !!find("depart"); }

const shownValue = (el: HTMLElement) => (el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text ?? "" : el instanceof HTMLInputElement ? el.value : squash(el.innerText || ""));
/** Elements that appeared after an action. */
async function appeared(before: Set<Element>, sel: string, ms = 1800): Promise<HTMLElement[]> {
  let last = -1;
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    await sleep(120);
    const now = deepQuerySelectorAll<HTMLElement>(sel).filter((e) => visible(e) && !before.has(e));
    if (now.length && now.length === last) return now;
    last = now.length;
  }
  return deepQuerySelectorAll<HTMLElement>(sel).filter((e) => visible(e) && !before.has(e));
}
const all = (sel: string) => new Set<Element>(deepQuerySelectorAll<HTMLElement>(sel).filter(visible));

async function setPlace(role: "from" | "to", code: string): Promise<string | null> {
  const where = role === "from" ? "the city you leave from" : "the destination";
  const field = find(role); if (!field) return `I can't find the field for ${where}`;
  const p = placeOfCode(code); const names = [p?.name ?? code, ...(p?.also ?? [])].map((n) => n.toLowerCase());
  const fits = (t: string) => new RegExp(`\\b${code}\\b`).test(t) ? 2 : names.some((n) => t.toLowerCase().includes(n)) && !/\b[A-Z]{3}\b/.test(t) ? 1 : 0;
  highlight(field, role === "from" ? "From" : "To");
  if (field instanceof HTMLSelectElement) {
    const o = [...field.options].sort((a, b) => fits(b.text + " " + b.value) - fits(a.text + " " + a.value))[0];
    if (!o || !fits(o.text + " " + o.value)) return `the list has no ${cityName(code)}`;
    setNativeValue(field, o.value); return null;
  }
  const OPT = "[role=option], li, [role=listbox] > *";
  let input = field as HTMLInputElement;
  let before = all(OPT);
  if (!(field instanceof HTMLInputElement) || field.readOnly) {
    const inputs = all("input");
    clickEl(field); 
    const box = (await appeared(inputs, "input"))[0] ?? (document.activeElement instanceof HTMLInputElement ? document.activeElement : null);
    if (!box) return `${where} did not open`;
    input = box as HTMLInputElement;
  }
  // The field takes a code when it says so, or when its example is one ("e.g. LHR").
  const wantsCode = input.maxLength === 3 || /\be\.?g\.?,?\s+[A-Z]{3}\b/.test(input.placeholder) || /\b(iata|airport code|3[- ]letter)\b/i.test(namesOf(input).join(" ") + " " + (input.pattern || "") + " " + (input.title || ""));
  for (const text of wantsCode ? [code] : [cityName(code), code]) {
    input.focus(); if (input.value) setNativeValue(input, "");
    before = new Set([...all(OPT)].filter((e) => !fits(squash((e as HTMLElement).innerText || ""))));
    setNativeValue(input, text);
    if (wantsCode) return input.value === code ? null : `${where} did not keep "${code}"`;
    const best = (await appeared(before, OPT)).map((e) => ({ e, s: fits(squash(e.innerText || "")) })).filter((x) => x.s).sort((a, b) => b.s - a.s || (a.e.innerText || "").length - (b.e.innerText || "").length)[0];
    if (!best) continue;
    clickEl(best.e); await sleep(300);
    const now = shownValue(field.isConnected && visible(field) ? field : find(role) ?? field);
    if (fits(now) || names.some((n) => now.toLowerCase().includes(n))) return null;
  }
  return `no suggestion fits ${cityName(code)} (${code})`;
}

const showsDay = (t: string, iso: string) => {
  const [y, m, d] = iso.split("-").map(Number); const mon = MONTHS[m - 1].slice(0, 3);
  return t.includes(iso) || new RegExp(`\\b0?${d}(?:st|nd|rd|th)?[ ,-]*${mon}`, "i").test(t) || new RegExp(`${mon}[a-z]*[ .]+0?${d}\\b`, "i").test(t) || new RegExp(`\\b(?:0?${d}/0?${m}|0?${m}/0?${d})/(?:${y}|${y % 100})\\b`).test(t);
};
/** The day in an open calendar: by a full date in its label, else by its number under the right month heading. */
function dayCell(iso: string): HTMLElement | null {
  const [y, m, d] = iso.split("-").map(Number); const mon = MONTHS[m - 1];
  const usable = (e: HTMLElement) => visible(e) && e.getAttribute("aria-disabled") !== "true";
  const byData = deepQuerySelectorAll<HTMLElement>(`[data-date^="${iso}"], [data-iso^="${iso}"], [datetime^="${iso}"], [data-day="${iso}"]`).find(usable); if (byData) return byData;
  const full = new RegExp(`(?:\\b${d}(?:st|nd|rd|th)?,? ${mon.slice(0, 3)}[a-z]*|${mon.slice(0, 3)}[a-z]* ${d}(?:st|nd|rd|th)?\\b).{0,3}\\b${y}`, "i");
  const byName = deepQuerySelectorAll<HTMLElement>("[aria-label]").find((e) => usable(e) && full.test((e.getAttribute("aria-label") || "").replace(/\s+/g, " "))); if (byName) return byName;
  const head = new RegExp(`^${mon.slice(0, 3)}(?:${mon.slice(3)})?[ ,']*(?:${y}|${y % 100})$`, "i");
  for (const h of deepQuerySelectorAll<HTMLElement>("*").filter((e) => e.childElementCount === 0 && visible(e) && head.test(squash(e.textContent || "")))) {
    for (let box: HTMLElement | null = h.parentElement, up = 0; box && up < 5; box = box.parentElement, up++) {
      const cells = [...box.querySelectorAll<HTMLElement>("*")].filter((e) => usable(e) && squash(e.textContent || "").replace(/\D.*$/, "") === String(d) && squash(e.textContent || "").length < 14);
      const days = [...box.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && /^\d{1,2}$/.test((e.textContent || "").trim())).length;
      if (days < 28) continue;
      // Two months side by side share a parent: then the first cell belongs to the first heading only.
      return days <= 42 ? cells[0] ?? null : null;
    }
  }
  return null;
}
async function setDate(role: "depart" | "return", iso: string): Promise<string | null> {
  const what = role === "depart" ? "the departure date" : "the return date";
  const field = find(role); if (!field) return `I can't find ${what}`;
  highlight(field, longDate(iso));
  if (field instanceof HTMLInputElement && field.type === "date") { setNativeValue(field, iso); return field.value === iso ? null : `${what} did not stay`; }
  const [y, m, d] = iso.split("-");
  if (field instanceof HTMLInputElement && !field.readOnly) {
    const fmt = namesOf(field).join(" ").toLowerCase().match(/\b(d{1,2}|m{1,2}|y{4})([/.-])(d{1,2}|m{1,2})\2(d{1,2}|y{2,4})\b/);
    if (fmt) {
      const v = [fmt[1], fmt[3], fmt[4]].map((k) => (k[0] === "d" ? d : k[0] === "m" ? m : k.length === 2 ? y.slice(2) : y)).join(fmt[2]);
      setNativeValue(field, v); await sleep(150); return field.value === v ? null : `${what} did not stay`;
    }
  }
  clickEl(field); await sleep(350);
  for (let k = 0; k < 14; k++) {
    const cell = dayCell(iso);
    if (cell) {
      clickEl(cell); await sleep(300);
      const done = deepQuerySelectorAll<HTMLElement>("button").find((b) => visible(b) && /^(done|apply|ok)$/i.test(labelOf(b))); if (done && dayCell(iso)) { clickEl(done); await sleep(200); }
      return showsDay(shownValue(field.isConnected ? field : find(role) ?? field), iso) ? null : `${what} did not stay`;
    }
    const next = deepQuerySelectorAll<HTMLElement>(CLICKABLE + ", [aria-label]").find((b) => visible(b) && /\bnext(?: month)?\b/i.test(b.getAttribute("aria-label") || labelOf(b)) && !/slide|page|offer/i.test(b.getAttribute("aria-label") || labelOf(b)));
    if (!next) break;
    clickEl(next); await sleep(180);
  }
  return `I can't find ${longDate(iso)} in the calendar`;
}
async function setPeople(adults: number): Promise<string | null> {
  const field = find("people");
  const has = (e: HTMLElement) => new RegExp(`(^|\\D)${adults}(\\D|$)`).test(shownValue(e));
  if (!field) return adults === 1 ? null : `I can't find where to set ${adults} adults`;
  if (field instanceof HTMLSelectElement) { const o = [...field.options].find((x) => parseInt(x.text, 10) === adults); if (!o) return `the list has no ${adults} adults`; setNativeValue(field, o.value); return null; }
  if (field instanceof HTMLInputElement && !field.readOnly) { setNativeValue(field, String(adults)); return field.value === String(adults) ? null : "the number of adults did not stay"; }
  if (has(field)) return null;
  const NUMS = "li, button, [role=button], [role=option], span, div";
  const before = all(NUMS); clickEl(field);
  const fresh = await appeared(before, NUMS);
  const row = fresh.filter((e) => /adult/i.test(e.innerText || "") || fresh.some((x) => x.contains(e) && /adult/i.test(x.innerText || "")));
  const num = row.find((e) => squash(e.innerText || "") === String(adults));
  if (num) clickEl(num);
  else {
    const plus = row.find((e) => /^(\+|add|increase.*|plus)$/i.test(squash(e.getAttribute("aria-label") || e.innerText || ""))); if (!plus) return `I can't set ${adults} adults here`;
    for (let k = 1; k < adults; k++) { clickEl(plus); await sleep(120); }
  }
  await sleep(150);
  const ok = deepQuerySelectorAll<HTMLElement>("button, [role=button]").find((b) => visible(b) && !before.has(b) && /^(apply|done|ok|confirm)$/i.test(labelOf(b))); if (ok) { clickEl(ok); await sleep(200); }
  return has(field) ? null : `I can't set ${adults} adults here`;
}

/** Null when the form is filled and Search was pressed. Else what went wrong, and then Search is not pressed. */
export async function fillFlightForm(t: Trip, progress: (s: string) => void): Promise<string | null> {
  const g = await gate("type", null, `Flight search form: ${cityName(t.frm!)} to ${cityName(t.to!)}`); if (!g.ok) return g.note;
  if (t.children || t.infants) return "I can only set adults in this form so far. Please set the children yourself";
  if (t.cabin !== "economy") return "I can only search economy in this form so far. Please set the class yourself";
  const steps: [string, () => Promise<string | null>][] = [[`From: ${cityName(t.frm!)}`, () => setPlace("from", t.frm!)], [`To: ${cityName(t.to!)}`, () => setPlace("to", t.to!)], [longDate(t.depart!), () => setDate("depart", t.depart!)], ...(t.ret ? [[`Back ${longDate(t.ret)}`, () => setDate("return", t.ret!)] as [string, () => Promise<string | null>]] : []), [`${t.adults} adult${t.adults > 1 ? "s" : ""}`, () => setPeople(t.adults)]];
  for (const [name, run] of steps) { progress(name); const bad = await run(); if (bad) return bad; }
  const btn = deepQuerySelectorAll<HTMLElement>(CLICKABLE).filter((b) => visible(b) && /^(?:search|find|show)(?: (?:for )?(?:flights?|now|results))?$/i.test(squash(labelOf(b))))[0];
  if (!btn) return "I filled in the form but can't find its Search button";
  progress("Search");
  const before = btn.isConnected;
  const r = await clickAndVerify(btn, "Search flights");
  return r.ok || (before && !btn.isConnected) || /nothing on the page changed/.test(r.note) ? null : r.note;
}
