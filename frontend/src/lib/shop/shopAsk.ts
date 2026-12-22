/** Turns "compare prices for X under Y in Z" into a product search, over one or more messages. Pure functions, no page access. */
export type Country = "IN" | "US" | "GB" | "CA" | "AU" | "IE" | "DE" | "FR" | "ES" | "IT" | "NL" | "AE" | "SG";
export const COUNTRIES: Record<Country, { name: string; currency: string; words: string }> = {
  IN: { name: "India", currency: "INR", words: "india" },
  US: { name: "the US", currency: "USD", words: "usa|u\\.s\\.a?\\.?|united states|america|the us|the states" },
  GB: { name: "the UK", currency: "GBP", words: "uk|u\\.k\\.|united kingdom|britain|england|scotland|wales" },
  CA: { name: "Canada", currency: "CAD", words: "canada" }, AU: { name: "Australia", currency: "AUD", words: "australia" },
  IE: { name: "Ireland", currency: "EUR", words: "ireland" }, DE: { name: "Germany", currency: "EUR", words: "germany" },
  FR: { name: "France", currency: "EUR", words: "france" }, ES: { name: "Spain", currency: "EUR", words: "spain" },
  IT: { name: "Italy", currency: "EUR", words: "italy" }, NL: { name: "the Netherlands", currency: "EUR", words: "netherlands|holland" },
  AE: { name: "the UAE", currency: "AED", words: "uae|dubai|united arab emirates" }, SG: { name: "Singapore", currency: "SGD", words: "singapore" },
};
export interface ShopState {
  q: string; country: Country | null; max: number | null; min: number | null; size: string | null; color: string | null;
  gender: "male" | "female" | null; cond: "new" | "secondhand"; rank: "price" | "rating"; ask: "product" | "country" | null;
}
export type ShopTurn = { kind: "none" } | { kind: "cancel" } | { kind: "ask" | "search"; state: ShopState; text: string };

const START: RegExp[] = [
  /\bcompare (?:the )?(?:prices?|costs?)(?: (?:of|for|on))?\b/i,
  /\bwhere (?:can|could|should) (?:i|we) (?:buy|get|find)\b/i,
  /\b(?:cheapest|best) place to (?:buy|get)\b/i,
  /^\W*(?:please )?(?:go )?shop(?:ping)? for\b/i,
  /\bsearch (?:the |all )?(?:shops|stores)(?: for)?\b/i,
  /\bacross (?:\w+ )?(?:shops|stores|sites|websites)\b/i,
  /\b(?=(?:find|get|show|buy|cheapest|best|lowest)\b.*\bonline\b(?! (?:store|shop|chat|course|form)))/i,
];
const NOT = /\b(?:on|in|from) this (?:page|site|shop|store|website)\b|\b(?:flights?|hotels?|trains?|bus(?:es)?|cabs?|tickets?)\b/i;
const COLORS = "black|white|red|blue|green|yellow|pink|purple|orange|brown|grey|gray|navy|beige|gold|silver|cream|maroon";
const SIZE = /\b(?:in )?(?:size|waist)\s+((?:uk|us|eu)\s*)?(\d{1,2}(?:\.5)?|x{0,3}[sl]|\dxl|m|small|medium|large)\b/i;
const CUR = "(?:rs\\.?|inr|usd|gbp|eur|[$€£₹])?\\s*", AMT = "(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k\\b)?", UNIT = "(?:\\s*(?:rupees?|rs\\.?|inr|dollars?|bucks|usd|pounds?|quid|gbp|euros?|eur)\\b)?";
const amount = (n: string, k?: string) => Number(n.replace(/,/g, "")) * (k ? 1000 : 1);

interface Read { patch: Partial<ShopState>; left: string }
function read(raw: string): Read {
  const patch: Partial<ShopState> = {}; let left = ` ${raw.replace(/[’‘]/g, "'").replace(/\s+/g, " ")} `;
  const take = (re: RegExp, f: (m: RegExpMatchArray) => void) => { const m = left.match(re); if (m) { f(m); left = left.replace(re, " "); } };
  const money = /₹|\brs\b|\binr\b|\brupees?\b/i.test(left) ? "IN" : /£|\bpounds?\b|\bquid\b|\bgbp\b/i.test(left) ? "GB" : /\$|\bdollars?\b|\bbucks\b|\busd\b/i.test(left) ? "US" : null;
  take(SIZE, (m) => { patch.size = `${m[1] ? m[1].trim().toUpperCase() + " " : ""}${({ small: "S", medium: "M", large: "L" } as Record<string, string>)[m[2].toLowerCase()] ?? m[2].toUpperCase()}`; });
  take(new RegExp(`\\b(?:between|from)\\s+${CUR}${AMT}${UNIT}\\s*(?:and|to|-)\\s*${CUR}${AMT}${UNIT}`, "i"), (m) => { patch.min = amount(m[1], m[2]); patch.max = amount(m[3], m[4]); });
  take(new RegExp(`\\b(?:under|below|less than|cheaper than|up to|at most|within|max(?:imum)? (?:of|price)|(?:with )?a budget of)\\s+${CUR}${AMT}${UNIT}`, "i"), (m) => { patch.max = amount(m[1], m[2]); });
  take(new RegExp(`\\b(?:over|above|more than|at least)\\s+${CUR}${AMT}${UNIT}`, "i"), (m) => { patch.min = amount(m[1], m[2]); });
  for (const [code, c] of Object.entries(COUNTRIES) as [Country, { words: string }][]) {
    // "\bus\b" alone is the word "us"; only "the US", "USA" and "in US" name the country.
    const w = code === "US" ? `${c.words}|(?<=\\bin )us` : c.words;
    if (!patch.country) take(new RegExp(`(?:\\b(?:in|from|within|for|to)\\s+)?(?:\\bthe\\s+)?(?<![\\w.])(?:${w})(?![\\w])`, "i"), () => { patch.country = code; });
  }
  if (!patch.country && money) patch.country = money as Country;
  take(/\b(?:brand[- ]new\b|(?:a |an )?new\b(?! (?:balance|era|york|look))),?/i, () => { patch.cond = "new"; });
  take(/,?\s*\bnot (?:used|second[- ]?hand|refurbished),?/i, () => { patch.cond = "new"; });
  take(/\b(?:second[- ]?hand|used|refurbished|pre-?owned)\b/i, () => { patch.cond ??= "secondhand"; });
  take(/\b(?:for )?(?:wom[ae]n|ladies|female)(?:'?s)?\b/i, () => { patch.gender = "female"; });
  take(/\b(?:for )?(?:m[ae]n|male|gents)(?:'?s)?\b/i, () => { patch.gender ??= "male"; });
  take(/\b(?:best|top|highest)[- ]rated\b/i, () => { patch.rank = "rating"; });
  take(/\b(?:cheapest|lowest|best)(?: prices?)?\b/i, () => { patch.rank ??= "price"; });
  const col = left.match(new RegExp(`\\b(${COLORS})\\b`, "i")); if (col) patch.color = col[1].toLowerCase();
  return { patch, left };
}
const EDGE = /^(?:[\s,.?!:;-]+|(?:please|for|of|on|a|an|the|me|us|some|any|and|to|in|with|at|i|want|need|would like|can you|could you|find|get|buy|show|give|tell|look|search|price|prices|cost|costs|what does|what do|what is|what's|how much is|how much are|how much does|is|are|it|online)\b)+|(?:[\s,.?!:;-]+|\b(?:please|for|of|on|the|me|us|and|to|in|with|at|cost|costs|price|prices|online|now|today|thanks))+$/gi;
const trim = (s: string) => { for (let p = ""; p !== s; ) { p = s; s = s.replace(EDGE, "").trim(); } return s.replace(/\s+([,.])/g, "$1").replace(/\s+/g, " "); };
const FILLER = new RegExp(`\\b(?:what|how|about|only|just|make|it|that|them|those|ones?|instead|show|the|and|but|in|for|with|please|is|are|there|any|same|now|then|ok|okay|check|try|prices?|actually|${COLORS})\\b|[\\s,.?!'-]+`, "gi");

const blank = (): ShopState => ({ q: "", country: null, max: null, min: null, size: null, color: null, gender: null, cond: "new", rank: "price", ask: null });
export function shopLine(s: ShopState): string {
  const cur = s.country ? COUNTRIES[s.country].currency : "";
  const lim = s.min !== null && s.max !== null ? `${money(s.min, cur)} to ${money(s.max, cur)}` : s.max !== null ? `up to ${money(s.max, cur)}` : s.min !== null ? `from ${money(s.min, cur)}` : "";
  return [s.q, s.gender ? `for ${s.gender === "male" ? "men" : "women"}` : "", s.size ? `size ${s.size}` : "", s.cond === "secondhand" ? "second-hand" : "new", lim, s.country ? `in ${COUNTRIES[s.country].name}` : ""].filter(Boolean).join(", ");
}
export function money(n: number, currency: string): string {
  try { return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: 0, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n); } catch { return `${n} ${currency}`; }
}
/** The country of a time zone, only where the zone names one of ours. */
export function homeCountry(tz: string): Country | null {
  if (/^Asia\/(Kolkata|Calcutta)$/.test(tz)) return "IN";
  if (tz === "Europe/London") return "GB";
  return /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Anchorage|Boise|Indiana\/.*|Kentucky\/.*)$|^Pacific\/Honolulu$/.test(tz) ? "US" : null;
}
export function shopTurn(prev: ShopState | null, raw: string, home: Country | null): ShopTurn {
  const start = raw.length < 220 && !NOT.test(raw) ? START.find((re) => re.test(raw)) : undefined;
  if (!start && !prev) return { kind: "none" };
  if (!start && /^\W*(?:no,? )?(?:never ?mind|cancel(?: (?:it|that))?|forget (?:it|that)|stop)\W*$/i.test(raw)) return { kind: "cancel" };
  let s: ShopState;
  if (start) {
    let text = raw; for (const re of START) text = text.replace(re, " ");
    const { patch, left } = read(text);
    s = { ...blank(), ...patch, q: trim(left) };
  } else {
    if (/^\W*(?:go|open|click|add|search|scroll|navigate|book|press|type|read|summari[sz]e|help)\b/i.test(raw) || raw.length > 120) return { kind: "none" };
    const { patch, left } = read(raw);
    if (prev!.ask === "product") s = { ...prev!, ...patch, q: trim(left), ask: null };
    else if (Object.keys(patch).length && !left.replace(FILLER, "")) {
      s = { ...prev!, ...patch, ask: null };
      if (patch.color && prev!.color !== patch.color) s.q = `${patch.color} ${prev!.color ? prev!.q.replace(new RegExp(`\\b${prev!.color}\\b`, "i"), "").trim() : prev!.q}`;
      // A limit in another currency means nothing after a change of country.
      if (patch.country && prev!.country && COUNTRIES[patch.country].currency !== COUNTRIES[prev!.country].currency) { s.max = patch.max ?? null; s.min = patch.min ?? null; }
    } else return { kind: "none" };
  }
  if (!s.q) return { kind: "ask", state: { ...s, ask: "product" }, text: "Which product should I compare prices for?" };
  s.country ??= home;
  if (!s.country) return { kind: "ask", state: { ...s, ask: "country" }, text: "Which country should I check, for example India, the UK or the US?" };
  return { kind: "search", state: { ...s, ask: null }, text: shopLine(s) };
}
