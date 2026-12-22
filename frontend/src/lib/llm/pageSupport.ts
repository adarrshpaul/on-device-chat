/**
 * Checks an answer that a small model wrote against the page text. No browser APIs, so tests run it in Node.
 *
 * An answer passes only when ONE place on the page (a line, its heading and the lines next to it) holds every number and name of
 * the answer, most of its other words, and at least half of the question. "Car insurance: £34" fails when £34 is the price of a licence.
 * This checks where the words come from. It does not prove that the answer is right.
 */
import { contentWords, sameWord, splitSentences, stemWord } from "../pageAnswer.ts";

export interface Supported { text: string; quote: string; heading: string }
const NOT_FOUND = /\bnot (?:found|mentioned|stated|specified|provided|listed|given|available)\b|\b(?:does not|doesn't|do not|don't) (?:say|mention|state|specify|provide|know)\b|\bno information\b/i;
/** "Can I pay by cheque?": the answer is a sentence of the page, so a model adds nothing when the rules have one. */
export const YES_NO = /^\W*(?:is|are|was|were|do|does|did|can|could|will|would|has|have|should|may|must)\b/i;
const numbers = (t: string) => (t.match(/\d[\d,.:]*\d|\d/g) || []).map((n) => n.replace(/,/g, "").replace(/^0+(?=\d)/, ""));
/** Words with a capital letter that do not start a sentence. */
const names = (t: string) => Array.from(t.matchAll(/(?<=[\p{L}\p{N},;:)"'’]\s+["'(]?)\p{Lu}[\p{L}\p{N}-]+/gu), (m) => m[0]);

/** Common English word groups for the check only: "tall" in the question, "Height" on the page. */
const LIKE = ["tall high height", "wide width", "long length", "deep depth", "heavy weigh weight", "make made material", "old previous former", "employ work job", "call codename name", "end until", "study learn", "teach instructor teacher", "back return"].map((g) => g.split(" ").map(stemWord));
const like = (a: string, b: string) => sameWord(a, b) || LIKE.some((g) => g.includes(a) && g.includes(b));

export const saysNotFound = (answer: string) => !answer.trim() || NOT_FOUND.test(answer);
const MONTHS = /\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
/** "April" and "Apr" are the same word here. Not "may", which is also a verb. */
const shortMonths = (t: string) => t.replace(MONTHS, (m, a: string) => (/^(?:january|february|march|april|june|july|august|sept|september|october|november|december)$/i.test(m) ? a[0].toUpperCase() + a.slice(1).toLowerCase() : m));
/** Without an opening such as "The text states that". */
const clean = (t: string) => { const s = t.replace(/\s+/g, " ").trim().replace(/^((?:yes|no),\s+)?(?:the (?:text|page|webpage) (?:states|says|mentions|shows|indicates) that|according to the (?:text|page|webpage),)\s+/i, "$1"); return s.charAt(0).toUpperCase() + s.slice(1); };
export function supportFor(question: string, answer: string, markdown: string, title = ""): Supported | null {
  const text = clean(answer);
  if (!text || NOT_FOUND.test(text)) return null;
  markdown = shortMonths(markdown); const checked = shortMonths(text);
  const units: { text: string; heading: string }[] = []; let heading = "", head = "";
  for (const line of markdown.split("\n")) {
    if (/^#+ /.test(line)) { heading = line.replace(/^#+ /, ""); head = ""; continue; }
    if (line.startsWith("|")) { const row = line.replace(/^\| | \|$/g, "").split(" | ").join(", "); if (!head) head = row; units.push({ text: row, heading: `${heading} ${row === head ? "" : head}`.trim() }); continue; }
    head = ""; for (const s of splitSentences(line.replace(/^- /, ""))) units.push({ text: s, heading });
  }
  const about = contentWords(title), askNumbers = numbers(question);
  let ask = Array.from(new Set(contentWords(question)));
  const nums = numbers(checked).filter((n) => !askNumbers.includes(n)), named = names(checked).filter((n) => !contentWords(n).every((w) => [...ask, ...about].some((a) => sameWord(a, w))));
  const said = Array.from(new Set(contentWords(checked.replace(/^\W*(?:yes|no)\b/i, "").replace(/\b(?:(?:kilo|centi|milli)?met(?:er|re)s?|feet|foot|inch(?:es)?|miles?)\b/gi, "")))).filter((w) => ![...ask, ...about].some((a) => sameWord(a, w)));
  if (!said.length && !nums.length && !YES_NO.test(question)) return null; // it only repeats the question
  // A price, date or name needs the words of the question next to it. For other answers, a question word that is nowhere on the page is just another wording.
  const strict = nums.length > 0 || named.length > 0;
  if (!strict) { const page = Array.from(new Set(units.flatMap((u) => contentWords(`${u.heading} ${u.text}`)))); const on = ask.filter((a) => [...page, ...about].some((w) => like(a, w))); if (on.length) ask = on; }
  // The money sign answers "cost". What must match is the thing that has the price.
  const money = /[$€£¥₹]\s?\d/.test(text);
  if (money) { const rest = ask.filter((a) => !sameWord(a, stemWord("cost"))); if (rest.length) ask = rest; }
  const cover = (want: string[], have: string[]) => (want.length ? want.filter((w) => have.some((h) => like(w, h))).length / want.length : 1);
  let best: { i: number; rank: number } | null = null;
  units.forEach((u, i) => {
    const own = contentWords(u.text); const near = [units[i - 1], units[i + 1]].filter((n) => n && n.heading === u.heading).map((n) => n.text).join(" ");
    const place = contentWords(`${u.heading} ${u.text} ${nums.length ? "" : near}`); // a price next to a line about something else is not its price
    const placeNums = numbers(u.text);
    if (nums.some((n) => !placeNums.includes(n)) || named.some((n) => cover(contentWords(n), [...own, ...contentWords(near)]) < 1)) return;
    if (askNumbers.some((n) => !numbers(`${u.heading} ${u.text}`).includes(n))) return;
    const wide = [...own, ...contentWords(u.heading), ...(nums.length ? [] : contentWords(near))];
    if (said.length && cover(said, [...own, ...contentWords(u.heading)]) < 0.3) return;
    const saidHere = cover(said, wide), askHere = cover(ask, [...place, ...about]);
    if (saidHere < 0.6 || askHere < 0.5) return;
    if (money && ask.length > 1 && cover(ask, [...contentWords(u.heading), ...own]) <= 0.5) return; // the page title does not count for a price
    // At least one word of the question must be at this place, not only in the page title.
    if (ask.length && !cover(ask, place)) return;
    const rank = saidHere + askHere + cover(ask, own) * (YES_NO.test(question) ? 1.5 : 0.5) + cover(said, own) - Math.min(0.2, u.text.length / 2000);
    if (!best || rank > best.rank) best = { i, rank };
  });
  const hit = best as { i: number } | null;
  if (!hit) return null;
  const u = units[hit.i]; const quote = u.text.length > 280 ? u.text.slice(0, u.text.lastIndexOf(" ", 280)) + " …" : u.text;
  // A small model can say "yes" where the page says "does not". For a yes or no question the page's own sentence is the answer.
  return { text: YES_NO.test(question) ? quote : text, quote, heading: u.heading };
}
