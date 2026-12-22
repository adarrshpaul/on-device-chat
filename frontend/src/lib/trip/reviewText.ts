/** Compares the text of a fare review page with the trip that the user asked for. Pure functions, no page access. */
import type { Chosen } from "./tripStore.ts";
import type { Trip } from "./tripAsk.ts";
import { cityName, placeOfCode } from "./places.ts";
import { longDate } from "./tripDates.ts";

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const dayMonths = (text: string): string[] => {
  const out: string[] = [];
  const M = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
  for (const m of text.toLowerCase().matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[ ,-]+${M}\\b`, "g"))) out.push(`${Number(m[1])} ${m[2]}`);
  for (const m of text.toLowerCase().matchAll(new RegExp(`\\b${M}[ .]+(\\d{1,2})\\b(?!:)`, "g"))) out.push(`${Number(m[2])} ${m[1]}`);
  for (const m of text.matchAll(/\b20\d\d-(\d\d)-(\d\d)\b/g)) out.push(`${Number(m[2])} ${MON[Number(m[1]) - 1]}`);
  return out;
};
const dm = (iso: string) => `${Number(iso.slice(8))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
export const showsDate = (text: string, iso: string): boolean => dayMonths(text).includes(dm(iso));
/** Airport codes on the page that belong to this city, e.g. NMI for Mumbai. */
const codesHere = (text: string, code: string) => (placeOfCode(code)?.codes ?? [code]).filter((c) => new RegExp(`\\b${c}\\b`).test(text));
export function showsPlace(text: string, code: string): "yes" | "other airport" | "no" {
  const here = codesHere(text, code);
  if (here.includes(code)) return "yes";
  if (here.length) return "other airport";
  const p = placeOfCode(code);
  return [p?.name ?? code, ...(p?.also ?? [])].some((n) => new RegExp(`\\b${n}\\b`, "i").test(text)) ? "yes" : "no";
}
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const hm12 = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")}`;
const num = (s: string) => Number(s.replace(/[^\d.]/g, ""));
const PRICE = "((?:[$€£₹]|Rs\\.?|INR|USD|GBP)\\s?\\d[\\d,]*(?:\\.\\d{1,2})?)";

export interface Review { ok: string[]; wrong: string[]; unknown: string[]; facts: string[]; total: string | null }
/** `selected`: names of paid extras that are already ticked. */
export function reviewTrip(text: string, trip: Trip, chosen: Chosen | undefined, selected: string[]): Review {
  const r: Review = { ok: [], wrong: [], unknown: [], facts: [], total: null };
  const flat = text.replace(/\s*\n+\s*/g, " | ");
  for (const [role, code] of [["From", trip.frm!], ["To", trip.to!]] as const) {
    const s = showsPlace(text, code);
    if (s === "yes") r.ok.push(`${role} ${cityName(code)}`);
    else if (s === "other airport") r.wrong.push(`${role}: this flight uses ${codesHere(text, code).join(" or ")}, another airport of ${cityName(code)}, not ${code}`);
    else r.unknown.push(`${role} ${cityName(code)}: I can't see it on this page`);
  }
  for (const m of text.matchAll(/\b([A-Z]{3})\s*[-–—→]\s*([A-Z]{3})\b/g)) {
    const [a, b] = [placeOfCode(m[1]), placeOfCode(m[2])]; const mine = [placeOfCode(trip.frm!), placeOfCode(trip.to!)];
    if (a && b && (!mine.includes(a) || !mine.includes(b))) { r.wrong.push(`Route: the page shows ${m[1]} to ${m[2]} (${a.name} to ${b.name})`); break; }
  }
  const seen = dayMonths(text);
  for (const iso of [trip.depart!, trip.ret].filter(Boolean) as string[]) {
    if (seen.includes(dm(iso))) r.ok.push(longDate(iso));
    else if (seen.length) r.wrong.push(`Date: I can't see ${longDate(iso)}. The page shows ${[...new Set(seen)].slice(0, 3).join(", ")}`);
    else r.unknown.push("Date: I can't see one on this page");
  }
  if (chosen && chosen.depart !== null) {
    const at = (m: number) => new RegExp(`(?<!\\d)0?${hm(m).replace(/^0/, "")}(?!\\d)`).test(text) || new RegExp(`(?<!\\d)0?${hm12(m)}\\s*${m >= 720 ? "p" : "a"}\\.?m\\b`, "i").test(text);
    if (at(chosen.depart) && (chosen.arrive === null || at(chosen.arrive))) r.ok.push(`${hm(chosen.depart)}${chosen.arrive !== null ? ` to ${hm(chosen.arrive)}` : ""}`);
    else r.wrong.push(`Time: I can't see the ${hm(chosen.depart)} departure that you chose`);
  }
  const who = flat.match(/\b(\d{1,2})\s*(?:\|\s*)?(?:travell?ers?|passengers?)\b/i);
  const want = trip.adults + trip.children + trip.infants;
  if (who) { if (Number(who[1]) === want) r.ok.push(`${want} traveller${want > 1 ? "s" : ""}`); else r.wrong.push(`Travellers: the page shows ${who[1]}, you asked for ${want}`); }
  const total = flat.match(new RegExp(`\\b(?:grand total|total (?:amount|fare|price|payable|cost)|amount (?:payable|to pay)|you pay|total)\\b[^|\\d]{0,24}(?:\\|\\s*)?${PRICE}`, "i"));
  if (total) {
    r.total = total[1].trim();
    if (chosen?.price) {
      const paying = trip.adults + trip.children, t = num(total[1]);
      // The list shows a price for one person. Some sites show it for all.
      if (t > chosen.price * paying * 1.01) r.wrong.push(`Price: the total is ${r.total}, more than the listed ${chosen.line.match(/[^,]*\S$/) ? chosen.line.split(", ").pop() : chosen.price}${paying > 1 ? ` for each of ${paying}` : ""}`);
    }
  } else r.unknown.push("Total: I can't see one on this page");
  const off = flat.match(new RegExp(`\\b([A-Z][A-Za-z ]{2,20}(?:off|discount))\\s*(?:\\|\\s*)?[-−–]\\s?${PRICE}`, "i"));
  if (off) r.facts.push(`Includes "${off[1].trim()}" of ${off[2]}. Such an offer can need a coupon or a sign-in`);
  for (const [rx, name] of [[/\b(?:cabin|hand|carry[- ]?on)(?: bag(?:gage)?)?\s*:?\s*(?:\|\s*)?(\d{1,2}\s?kg[^|]{0,14})/i, "Cabin bag"], [/\bcheck(?:ed)?[- ]?(?:in)?(?: bag(?:gage)?)?\s*:?\s*(?:\|\s*)?(\d{1,2}\s?kg[^|]{0,14})/i, "Checked bag"]] as const) {
    const m = flat.match(rx); if (m) r.facts.push(`${name}: ${m[1].trim()}`);
  }
  const refund = flat.match(/\b((?:partially |fully |non[- ]?)refundable)\b/i); if (refund) r.facts.push(`Fare: ${refund[1].toLowerCase()}`);
  const fee = flat.split("|").map((x) => x.trim()).find((x) => /cancel/i.test(x) && new RegExp(PRICE).test(x) && x.length < 140);
  if (fee) r.facts.push(`Cancelling: "${fee}"`);
  for (const s of selected) r.wrong.push(`Already ticked: ${s}`);
  return r;
}
export function reviewReply(r: Review): string {
  const lines = [r.total ? `**Total: ${r.total}.**` : "", r.wrong.length ? `**Check before you continue:**\n${r.wrong.map((x) => `- ${x}`).join("\n")}` : "", r.ok.length ? `Matches your request: ${r.ok.join(", ")}.` : "", r.unknown.length ? `${r.unknown.join(". ")}.` : "", r.facts.length ? r.facts.map((x) => `- ${x}`).join("\n") : ""];
  return `${lines.filter(Boolean).join("\n\n")}\n\nNow it is your turn: sign in, enter the travellers and pay on the site. I don't do those steps.`;
}
