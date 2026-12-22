/**
 * Turns what the user says into a flight trip, over one or more messages. Pure functions, no page access.
 * A missing, unknown or impossible item makes a question. Nothing is guessed in silence: the reply always repeats the full trip.
 */
import { closestLabel } from "../closestLabel.ts";
import { readLimits, readRank, type OfferLimits, type OfferRank } from "../webTask/offerAsk.ts";
import { cityName, findPlaces, placeOfCode, PLACES } from "./places.ts";
import { addDays, findDates, longDate } from "./tripDates.ts";

export type Field = "from" | "to" | "depart" | "return" | "adults";
export interface Trip {
  frm: string | null; to: string | null; depart: string | null; ret: string | null; round: boolean;
  adults: number; children: number; infants: number; cabin: "economy" | "premium_economy" | "business";
  limits: OfferLimits; rank: OfferRank | null;
}
export interface TripState { trip: Trip; ask: Field | null; /** "Did you mean Mumbai?" */ maybe?: { field: "from" | "to"; code: string } | null; problem?: string }
export type TripTurn = { kind: "none" } | { kind: "cancel" } | { kind: "ask" | "ready"; state: TripState; text: string };

const NO_LIMITS: OfferLimits = { maxPrice: null, minPrice: null, stops: null, after: null, before: null, minRating: null };
const empty = (): Trip => ({ frm: null, to: null, depart: null, ret: null, round: false, adults: 1, children: 0, infants: 0, cabin: "economy", limits: { ...NO_LIMITS }, rank: null });
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const N = "(\\d{1,2}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)";
const n = (s: string) => NUM[s] ?? Number(s);
const FLIGHT = /\b(flights?|fly|flying|plane|airfares?|air tickets?|round trip)\b/;
const FILLER = /\b(um+|uh+|please|on|the|for|a|an|from|to|and|with|make|it|change|that|i|me|my|is|in|at|of|actually|instead|no|yes|okay|ok|sorry|want|would|like|will|be|leaving|going|flying|travel(?:ling)?|date|departure|class|then|just|us|both|cheapest|fastest|returning|return|back|coming|let'?s|trip|flights?)\b/g;

interface Found { trip: Partial<Trip>; bare: string[]; unknown: { field: "from" | "to"; word: string } | null; dateProblem: string | null; retProblem: string | null; any: boolean; left: string }

function read(raw: string, today: string): Found {
  const low = raw.toLowerCase().replace(/[’‘]/g, "'");
  const trip: Partial<Trip> = {}; const bare: string[] = [];
  let left = low;
  const blank = (s: number, e: number) => { left = left.slice(0, s) + " ".repeat(e - s) + left.slice(e); };
  const places = findPlaces(raw);
  places.forEach((p, i) => {
    const before = low.slice(0, p.start).match(/\b(from|to|towards|leaving|reach|visit)\s+(?:the\s+)?$/)?.[1];
    if (before === "from" || before === "leaving") trip.frm ??= p.code;
    else if (before) trip.to ??= p.code;
    else if (/^\s*(?:to|-|–|→)\s/.test(low.slice(p.end)) && places[i + 1]) trip.frm ??= p.code;
    else bare.push(p.code);
    blank(p.start, p.end);
  });
  let dateProblem: string | null = null, retProblem: string | null = null;
  for (const d of findDates(raw, today)) {
    const back = /\b(return(?:ing)?|back|until|till|coming home)\b[^,;]{0,16}$/.test(low.slice(0, d.start)) || trip.depart !== undefined;
    if (back) { if (d.iso) trip.ret = d.iso; else retProblem = d.why ?? null; trip.round = true; }
    else if (d.iso) trip.depart = d.iso; else dateProblem = d.why ?? null;
    blank(d.start, d.end);
  }
  if (/\b(round trip|return (?:flight|trip|ticket)|both ways|returning)\b/.test(low)) trip.round = true;
  const take = (rx: RegExp, f: (m: RegExpMatchArray) => void) => { const m = left.match(rx); if (m) { f(m); blank(m.index!, m.index! + m[0].length); } };
  take(new RegExp(`\\b${N}\\s+(?:child(?:ren)?|kids?)\\b`), (m) => { trip.children = n(m[1]); });
  take(new RegExp(`\\b${N}\\s+(?:infants?|bab(?:y|ies))\\b`), (m) => { trip.infants = n(m[1]); });
  take(new RegExp(`\\b${N}\\s+(?:adults?|people|persons?|passengers?|travell?ers?|of us|tickets?|seats?)\\b`), (m) => { trip.adults = n(m[1]); });
  take(/\b(?:me and my|my) (?:wife|husband|partner|friend|mother|father|brother|sister) and (?:me|i)\b|\bme and my (?:wife|husband|partner|friend|mother|father|brother|sister)\b/, () => { trip.adults = 2; });
  take(/\bpremium economy\b/, () => { trip.cabin = "premium_economy"; });
  take(/\bbusiness(?: class)?\b/, () => { trip.cabin = "business"; });
  take(/\beconomy(?: class)?\b/, () => { trip.cabin = "economy"; });
  const limits = readLimits(left); const rank = readRank(left);
  if (Object.values(limits).some((x) => x !== null)) trip.limits = limits;
  if (rank) trip.rank = rank;
  // "to Hogsmeade": a name after from or to that we do not know.
  let unknown: Found["unknown"] = null;
  for (const m of left.matchAll(/\b(from|to)\s+([a-z]{3,}(?: [a-z]{4,})?)/g)) {
    const field = m[1] as "from" | "to"; const words = m[2].split(" ").filter((w) => !/^(on|in|at|for|the|next|this|under|after|before|leaving|returning|weekend|fly|go|book|get|find|travel|be|return|reach|visit|see|flight|flights|please|and|with|my|here|there|business|economy|cheapest|non|direct|morning|evening|afternoon|night)$/.test(w));
    if (words.length && words[0] === m[2].split(" ")[0] && !(field === "from" ? trip.frm : trip.to)) unknown ??= { field, word: words.join(" ") };
  }
  const any = Object.keys(trip).length > 0 || bare.length > 0 || !!dateProblem || !!retProblem;
  left = left.replace(FILLER, " ").replace(/[^a-z0-9]+/g, " ").trim();
  return { trip, bare, unknown, dateProblem, retProblem, any, left };
}

function starts(raw: string, f: Found): boolean {
  const t = raw.toLowerCase().replace(/^[\s,.!?]*(?:(?:um+|uh+|ok(?:ay)?|so|please|hey|hi|hello)[\s,.!?]+)*/, "");
  if (/^(how|who|why|when|where|translate|send|summar|explain|sort|filter|compare|remove|scroll)\b/.test(t) || /\b(trains?|bus(?:es)?|hotels?|cabs?|taxi)\b/.test(t)) return false;
  const both = !!f.trip.frm && !!f.trip.to;
  if (both && (FLIGHT.test(t) || f.trip.depart || f.dateProblem || f.trip.round || f.left.split(" ").filter(Boolean).length === 0)) return true;
  if (!FLIGHT.test(t)) return false;
  return !!(f.trip.frm || f.trip.to) || /\b(?:book|find|get|need|want|search|look)\b.{0,16}\b(?:an? (?:flight|plane ticket|air ticket)|flights)\b(?! (?:under|below|after|before|with|on this))/.test(t);
}

/** Trip words with a train, bus or hotel: not built, so say so. */
export function otherTravel(raw: string): string | null {
  const m = raw.toLowerCase().match(/\b(train|bus|hotel|cab|taxi)s?\b/);
  return m && findPlaces(raw).length > 0 && /\b(book|find|get|from|to|in|need|search)\b/i.test(raw) && !/^\W*(how|who|why|what is|when)\b/i.test(raw) ? m[1] : null;
}

const QUESTION: Record<Field, string> = { from: "Which city do you fly from?", to: "Which city do you fly to?", depart: "Which date do you want to fly?", return: "Which date do you want to fly back?", adults: "How many adults? One booking can have up to 9 travellers." };

function settle(s: TripState): TripTurn {
  const t = s.trip;
  let ask: Field | null = null;
  if (t.frm && t.to && placeOfCode(t.frm) === placeOfCode(t.to)) { s.problem = `Both cities are ${cityName(t.frm)}.`; t.to = null; }
  if (t.ret && t.depart && t.ret < t.depart) { s.problem = `${longDate(t.ret)} is before you leave.`; t.ret = null; }
  if (t.adults < 1 || t.adults + t.children > 9 || t.infants > t.adults) { ask = "adults"; }
  if (t.round && !t.ret) ask = "return";
  if (!t.depart) ask = "depart";
  if (!t.to) ask = "to";
  if (!t.frm) ask = "from";
  if (s.maybe) ask = s.maybe.field;
  s.ask = ask;
  if (!ask) return { kind: "ready", state: { ...s, problem: undefined }, text: tripLine(t) };
  const q = s.maybe ? `Did you mean ${cityName(s.maybe.code)}?` : QUESTION[ask];
  return { kind: "ask", state: s, text: s.problem ? `${s.problem} ${q}` : q };
}

export function tripLine(t: Trip): string {
  const who = [`${t.adults} adult${t.adults > 1 ? "s" : ""}`, t.children ? `${t.children} child${t.children > 1 ? "ren" : ""}` : "", t.infants ? `${t.infants} infant${t.infants > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
  return `${cityName(t.frm!)} (${t.frm}) to ${cityName(t.to!)} (${t.to}), ${longDate(t.depart!)}${t.ret ? `, back ${longDate(t.ret)}` : ""}, ${who}, ${t.cabin.replace("_", " ")}`;
}

/** One user message. `prev` is the trip in progress, or null. */
export function tripTurn(prev: TripState | null, raw: string, today: string): TripTurn {
  const f = read(raw, today);
  const low = raw.toLowerCase().trim();
  const fresh = starts(raw, f);
  const words = f.left.split(" ").filter(Boolean).length;
  if (prev && /^\W*(cancel|forget|drop|never ?mind|stop)\b/.test(low) && low.split(/\s+/).length <= 5) return { kind: "cancel" };
  const s: TripState = prev ? { trip: { ...prev.trip }, ask: prev.ask, maybe: null } : { trip: empty(), ask: null };
  if (prev?.maybe && /^\W*(yes|yeah|yep|correct|right|sure)\b/.test(low)) { s.trip[prev.maybe.field === "from" ? "frm" : "to"] = prev.maybe.code; return settle(s); }
  if (prev?.maybe && /^\W*(no|nope)\W*$/.test(low)) return settle(s);
  if (!fresh) {
    if (!prev) return { kind: "none" };
    const number = prev.ask === "adults" ? low.match(new RegExp(`^\\W*${N}\\W*$`)) : null;
    if (number) { s.trip.adults = n(number[1]); return settle(s); }
    const place = prev.ask === "from" || prev.ask === "to";
    if (prev.ask && place && !f.any && words > 0 && words <= 2) {
      const c = closestLabel(f.left, PLACES.flatMap((p) => [p.name, ...(p.also ?? [])]));
      const code = c.options.length === 1 ? findPlaces(c.options[0])[0]?.code : undefined;
      if (code) return settle({ ...s, maybe: { field: prev.ask as "from" | "to", code } });
      if (/\b(page|this|click|open|show|scroll|go|what|how)\b/.test(low)) return { kind: "none" };
      return settle({ ...s, problem: `I don't know an airport for "${f.left}".` });
    }
    // A change or an answer has little text besides the trip facts. A time or price limit alone belongs to the results list.
    const facts = Object.keys(f.trip).filter((k) => k !== "limits" && k !== "rank").length + f.bare.length > 0 || f.dateProblem || f.retProblem;
    if (!facts || words > (prev.ask ? 3 : 1)) return { kind: "none" };
  } else if (prev && f.trip.frm && f.trip.to) { s.trip = empty(); }
  else if (prev && !prev.ask) { s.trip = empty(); }

  const { limits, ...rest } = f.trip;
  if (prev && !fresh && prev.ask === "return" && rest.depart && !rest.ret) { rest.ret = rest.depart; delete rest.depart; }
  // A new outward date after the old return date: ask for the return again.
  Object.assign(s.trip, rest);
  if (limits) s.trip.limits = limits;
  for (const code of f.bare) {
    const field = s.ask === "to" || (s.trip.frm && !s.trip.to) ? "to" : !s.trip.frm ? "frm" : null;
    if (field) s.trip[field === "to" ? "to" : "frm"] = code;
  }
  if (f.unknown) {
    const { field, word } = f.unknown;
    const c = closestLabel(word, PLACES.flatMap((p) => [p.name, ...(p.also ?? [])]));
    const code = c.options.length === 1 ? findPlaces(c.options[0])[0]?.code : undefined;
    if (code) s.maybe = { field, code }; else s.problem = `I don't know an airport for "${word}".`;
  }
  if (f.dateProblem) { s.trip.depart = null; s.problem = f.dateProblem.replace(/^is /, "That date is ") + "."; }
  if (f.retProblem) { s.trip.ret = null; s.problem = f.retProblem.replace(/^is /, "That date is ") + "."; }
  return settle(s);
}
export { addDays };
