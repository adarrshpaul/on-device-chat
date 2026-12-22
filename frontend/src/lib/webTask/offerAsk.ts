/**
 * Questions and commands about a list of results (flights, products, rooms): "the cheapest non-stop", "compare the first three",
 * "book the fastest". Pure text and numbers, no page access. offers.ts reads the rows from the page.
 */
export interface OfferFacts {
  title: string;
  price: number | null;
  priceText: string;
  minutes: number | null;
  stops: number | null;
  /** Minutes after midnight. */
  depart: number | null;
  arrive: number | null;
  rating: number | null;
  /** Airports of a flight, first and last, as codes. */
  route?: [string, string] | null;
  /** All text of the row, lower case, for names such as an airline or a brand. */
  text: string;
}
export type OfferRank = "price" | "priciest" | "duration" | "rating" | "earliest" | "latest";
export interface OfferAsk {
  act: "tell" | "compare" | "open";
  rank: OfferRank | null;
  /** 1-based place in the list ("the second one"). */
  place: number | null;
  count: number;
  maxPrice: number | null;
  minPrice: number | null;
  stops: number | null;
  after: number | null;
  before: number | null;
  minRating: number | null;
}

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, "1st": 1, "2nd": 2, "3rd": 3, "4th": 4, "5th": 5 };
const num = (s?: string): number | null => (s ? (NUM[s] ?? (Number(s) || null)) : null);
const money = (s: string) => Number(s.replace(/,/g, ""));

function clock(m: RegExpMatchArray | null): number | null {
  if (!m) return null;
  if (/noon/.test(m[1])) return 720;
  let h = Number(m[1]);
  const pm = /p/.test(m[3] ?? "");
  if (pm && h < 12) h += 12;
  if (/a/.test(m[3] ?? "") && h === 12) h = 0;
  return h <= 24 ? h * 60 + Number(m[2] ?? 0) : null;
}

export type OfferLimits = Pick<OfferAsk, "maxPrice" | "minPrice" | "stops" | "after" | "before" | "minRating">;
export function readRank(t: string): OfferRank | null {
  return /\b(cheapest|lowest|least expensive|best price)\b/.test(t) ? "price"
    : /\b(most expensive|priciest|highest price)\b/.test(t) ? "priciest"
    : /\b(fastest|quickest|shortest)\b/.test(t) ? "duration"
    : /\b(best|highest|top)[ -]rated\b|\bhighest rating\b|\bbest (?:rating|reviews)\b/.test(t) ? "rating"
    : /\bearliest\b/.test(t) ? "earliest" : /\b(latest|last) (?:flight|train|bus|departure|one)\b/.test(t) ? "latest" : null;
}
/** Limits in lower-case text: price, stops, time of day, stars. */
export function readLimits(t: string): OfferLimits {
  const max = t.match(/\b(?:under|below|less than|cheaper than|up to|at most|within)\s*(?:rs\.?|inr|[$€£₹])?\s*(\d[\d,]*(?:\.\d+)?)(?!\s*(?:am|pm|:|hour|h\b|star))/);
  const min = t.match(/\b(?:over|above|more than|at least)\s*(?:rs\.?|inr|[$€£₹])\s*(\d[\d,]*(?:\.\d+)?)/);
  const stops = /\b(?:non[- ]?stop|direct)\b/.test(t) ? 0 : num(t.match(/\b(one|two|1|2)[- ]stop/)?.[1]);
  const T = "(noon|\\d{1,2})(?::(\\d{2}))?\\s*([ap]\\.?m)?";
  const after = clock(t.match(new RegExp(`\\b(?:after|leaving after|departing after)\\s+${T}\\b`)));
  const before = clock(t.match(new RegExp(`\\b(?:before|leaving before|departing before)\\s+${T}\\b`)));
  const stars = t.match(/\b(\d(?:\.\d)?)(?:\s*\+)?\s*stars?\b/);
  return { maxPrice: max ? money(max[1]) : null, minPrice: min ? money(min[1]) : null, stops, after, before, minRating: stars ? Number(stars[1]) : null };
}

/** Null when the text is not about picking or comparing results. */
export function parseOfferAsk(raw: string): OfferAsk | null {
  const t = raw.toLowerCase().replace(/[?!]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > 160 || /^(?:sort|filter|search|add|remove|delete|show only|only show)\b/.test(t)) return null;
  const rank = readRank(t);
  const compare = /\bcompare\b|\bside by side\b/.test(t);
  const open = /^(?:please |can you |could you |i want to |i'd like to |go ahead and )*(?:book|buy|open|select|choose|pick|take|reserve|order)\b/.test(t);
  const place = num(t.match(/\b(first|second|third|fourth|fifth|[1-5](?:st|nd|rd|th))\b(?! (?:two|three|four|five|six|\d))/)?.[1]);
  const many = num(t.match(/\b(?:first|top|cheapest|fastest|best) (two|three|four|five|six|\d)\b/)?.[1]) ?? num(t.match(/\b(two|three|four|five|six|\d) (?:cheapest|fastest|best)\b/)?.[1]);
  const { maxPrice, minPrice, stops, after, before, minRating } = readLimits(t);
  const filtered = [maxPrice, minPrice, stops, after, before, minRating].some((x) => x !== null);
  const asks = /^(?:what|which|show|find|list|give|tell|are there|is there|any|how much|who)\b/.test(t);
  // "Open the pricing page" and "what is the first step" are not about results.
  if (!(compare || rank || (open && place) || (asks && filtered))) return null;
  if (compare && !rank && !many && !place && !filtered && !/\b(flights?|results?|options?|products?|items?|hotels?|trains?|them|these|offers?)\b/.test(t)) return null;
  return {
    act: compare ? "compare" : open ? "open" : "tell",
    rank, place: many ? null : rank && place === 1 ? null : place,
    count: Math.min(6, many ?? (compare || (filtered && !rank) ? 3 : 1)),
    maxPrice, minPrice, stops, after, before, minRating,
  };
}

/** Times of day in minutes. The am or pm must be a whole word: "18:30 AMD" is Ahmedabad, not morning. */
export function timesIn(text: string): number[] {
  return [...text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)(?!\d)(?:\s*([ap])\.?m\b\.?)?/gi)].map((m) => ((Number(m[1]) % (m[3] ? 12 : 24)) + (/p/i.test(m[3] ?? "") ? 12 : 0)) * 60 + Number(m[2]));
}

const RANK: Record<OfferRank, (o: OfferFacts) => number | null> = {
  price: (o) => o.price, priciest: (o) => (o.price === null ? null : -o.price), duration: (o) => o.minutes,
  rating: (o) => (o.rating === null ? null : -o.rating), earliest: (o) => o.depart, latest: (o) => (o.depart === null ? null : -o.depart),
};
export const RANK_NAME: Record<OfferRank, string> = { price: "cheapest", priciest: "most expensive", duration: "fastest", rating: "best rated", earliest: "earliest", latest: "latest" };

/** Words in the request that name something in some rows but not in all ("air india"). */
function namedIn(ask: string, rows: OfferFacts[]): string[] {
  const words = ask.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? [];
  const skip = /^(the|and|for|with|under|below|after|before|flights?|results?|cheapest|lowest|fastest|best|rated|first|second|third|compare|book|buy|open|show|find|which|what|non-?stop|stops?|direct|from|price|one|two|three|four|five|all|any|there|are|than|less|more|leaving|least|most|expensive|options?|products?|items?|star|stars|give|tell|list|select|choose|pick|take|order|please|can|you|top|now|its|this|that|page|earliest|latest|shortest|quickest|over|above)$/;
  return words.filter((w) => !skip.test(w)).filter((w) => { const n = rows.filter((r) => r.text.includes(w)).length; return n > 0 && n < rows.length; });
}

export interface OfferPick<T extends OfferFacts> { rows: T[]; matched: number; names: string[]; missing: string | null }
export function pickOffers<T extends OfferFacts>(ask: OfferAsk, raw: string, rows: T[]): OfferPick<T> {
  const names = namedIn(raw, rows);
  // A limit on a fact that no row shows must not pass or fail in silence.
  const need: [boolean, (o: OfferFacts) => unknown, string][] = [
    [ask.stops !== null, (o) => o.stops, "the number of stops"], [ask.after !== null || ask.before !== null || ask.rank === "earliest" || ask.rank === "latest", (o) => o.depart, "times"],
    [ask.minRating !== null || ask.rank === "rating", (o) => o.rating, "ratings"], [ask.rank === "duration", (o) => o.minutes, "how long each one takes"],
    [ask.maxPrice !== null || ask.minPrice !== null || ask.rank === "price" || ask.rank === "priciest", (o) => o.price, "prices"],
  ];
  const missing = need.find(([on, get]) => on && rows.every((r) => get(r) === null))?.[2] ?? null;
  if (missing) return { rows: [], matched: 0, names, missing };
  let ok = rows.filter((r) =>
    (ask.maxPrice === null || (r.price !== null && r.price <= ask.maxPrice)) && (ask.minPrice === null || (r.price !== null && r.price >= ask.minPrice)) &&
    (ask.stops === null || r.stops === ask.stops) && (ask.after === null || (r.depart !== null && r.depart >= ask.after)) &&
    (ask.before === null || (r.depart !== null && r.depart < ask.before)) && (ask.minRating === null || (r.rating !== null && r.rating >= ask.minRating)) && names.every((n) => r.text.includes(n)));
  if (ask.rank) {
    const f = RANK[ask.rank];
    ok = ok.filter((r) => f(r) !== null).sort((a, b) => f(a)! - f(b)! || (a.price ?? Infinity) - (b.price ?? Infinity));
  }
  const matched = ok.length;
  return { rows: ask.place ? ok.slice(ask.place - 1, ask.place) : ok.slice(0, ask.count), matched, names, missing: null };
}

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function offerLine(o: OfferFacts): string {
  const parts = [o.title];
  if (o.route) parts.push(`${o.route[0]} to ${o.route[1]}`);
  if (o.depart !== null && o.arrive !== null) parts.push(`${hm(o.depart)} to ${hm(o.arrive)}`);
  if (o.minutes !== null) parts.push(`${Math.floor(o.minutes / 60)}h ${o.minutes % 60}m`);
  if (o.stops !== null) parts.push(o.stops === 0 ? "non-stop" : `${o.stops} stop${o.stops > 1 ? "s" : ""}`);
  if (o.rating !== null) parts.push(`rated ${o.rating}`);
  if (o.priceText) parts.push(o.priceText);
  return parts.join(", ");
}
