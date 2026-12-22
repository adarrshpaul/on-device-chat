/** Finds dates in a request. Dates are "YYYY-MM-DD" text in the user's own calendar. A date that does not exist is reported, never moved. */
export interface DateHit { iso: string | null; start: number; end: number; why?: string }
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth", "twenty[- ]first", "twenty[- ]second", "twenty[- ]third", "twenty[- ]fourth", "twenty[- ]fifth", "twenty[- ]sixth", "twenty[- ]seventh", "twenty[- ]eighth", "twenty[- ]ninth", "thirtieth", "thirty[- ]first"];
const utc = (iso: string) => new Date(iso + "T00:00:00Z");
export const addDays = (iso: string, n: number): string => new Date(utc(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
export const longDate = (iso: string): string => { const d = utc(iso); const w = DAYS[d.getUTCDay()], m = MONTHS[d.getUTCMonth()]; return `${w[0].toUpperCase()}${w.slice(1)} ${d.getUTCDate()} ${m[0].toUpperCase()}${m.slice(1)} ${d.getUTCFullYear()}`; };
export const localToday = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function make(y: number, m: number, d: number): string | null {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const x = new Date(iso + "T00:00:00Z");
  return Number.isNaN(x.getTime()) || x.getUTCDate() !== d || x.getUTCMonth() + 1 !== m ? null : iso;
}

export function findDates(raw: string, today: string): DateHit[] {
  let t = raw.toLowerCase();
  const out: DateHit[] = [];
  const [ty, tm] = today.split("-").map(Number);
  const add = (start: number, len: number, iso: string | null, why?: string) => {
    if (iso && iso < today) { iso = null; why = "is in the past"; }
    if (iso && iso > addDays(today, 365)) { iso = null; why = "is more than a year away"; }
    out.push({ iso, start, end: start + len, why });
    t = t.slice(0, start) + " ".repeat(len) + t.slice(start + len);
  };
  const each = (rx: RegExp, f: (m: RegExpMatchArray) => void) => { for (const m of [...t.matchAll(rx)]) if (t.slice(m.index!, m.index! + m[0].length).trim()) f(m); };
  const dated = (m: RegExpMatchArray, d: number, mo: number, y?: string) => {
    const text = m[0].trim();
    if (y) { const iso = make(y.length === 2 ? 2000 + Number(y) : Number(y), mo, d); return add(m.index!, m[0].length, iso, iso ? undefined : `${text} is not a real date`); }
    const now = make(ty, mo, d), next = make(ty + 1, mo, d);
    const iso = now && now >= today ? now : next;
    add(m.index!, m[0].length, iso, iso ? undefined : `${text} is not a real date`);
  };
  const day = (s: string) => { const n = parseInt(s, 10); return Number.isNaN(n) ? ORD.findIndex((o) => new RegExp(`^${o}$`).test(s)) + 1 : n; };
  const month = (s: string) => MONTHS.findIndex((x) => x.startsWith(s.slice(0, 3))) + 1;
  const M = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\b\\.?";
  const D = `(\\d{1,2}(?:st|nd|rd|th)?|${ORD.slice().reverse().join("|")})`;
  each(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g, (m) => dated(m, Number(m[3]), Number(m[2]), m[1]));
  each(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d|\d\d)\b/g, (m) => dated(m, Number(m[1]), Number(m[2]), m[3]));
  each(new RegExp(`\\b${D}\\s*(?:of\\s+)?${M}(?:,?\\s+(20\\d\\d))?`, "g"), (m) => dated(m, day(m[1]), month(m[2]), m[3]));
  each(new RegExp(`\\b${M}\\s+(?:the\\s+)?${D}(?!\\d)\\b(?:,?\\s+(20\\d\\d))?`, "g"), (m) => dated(m, day(m[2]), month(m[1]), m[3]));
  each(/\b(\d{1,2})\/(\d{1,2})\b/g, (m) => dated(m, Number(m[1]), Number(m[2])));
  each(/\bnew year'?s?(?:'s)? day\b/g, (m) => dated(m, 1, 1));
  each(/\bchristmas(?: day)?\b/g, (m) => dated(m, 25, 12));
  each(/\bday after tomorrow\b/g, (m) => add(m.index!, m[0].length, addDays(today, 2)));
  each(/\btomorrow\b/g, (m) => add(m.index!, m[0].length, addDays(today, 1)));
  each(/\b(?:today|tonight)\b/g, (m) => add(m.index!, m[0].length, today));
  const NUM: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
  each(/\bin (\d{1,3}|a|one|two|three|four|five|six|seven|ten) (days?|weeks?)\b/g, (m) => add(m.index!, m[0].length, addDays(today, (NUM[m[1]] ?? Number(m[1])) * (m[2][0] === "w" ? 7 : 1))));
  each(new RegExp(`\\b(?:(this|next|coming)\\s+)?(${DAYS.join("|")})\\b`, "g"), (m) => {
    const now = utc(today).getUTCDay(), want = DAYS.indexOf(m[2]);
    let ahead = (want - now + 7) % 7 || 7;
    // "Next Friday" said on a Tuesday is the Friday of the next week. Said for a day that this week no longer has, it is the nearest one.
    if (m[1] === "next" && (want || 7) > (now || 7)) ahead += 7;
    add(m.index!, m[0].length, addDays(today, ahead));
  });
  // "The 15th": the next 15th.
  each(/\b(?:on |the |on the )(\d{1,2})(?:st|nd|rd|th)\b/g, (m) => {
    for (let k = 0; k < 3; k++) { const mo = ((tm - 1 + k) % 12) + 1; const iso = make(ty + (tm - 1 + k > 11 ? 1 : 0), mo, Number(m[1])); if (iso && iso >= today) return add(m.index!, m[0].length, iso); }
    add(m.index!, m[0].length, null, `${m[0].trim()} is not a real date`);
  });
  return out.sort((a, b) => a.start - b.start);
}
