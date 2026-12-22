/**
 * Short answers to questions about the page, in the page's own words.
 *
 * It picks one sentence, table row or section from the live page. It never writes a fact itself, so it cannot invent one.
 * It returns null when no sentence fits well enough. The caller must then say that the page does not have the answer.
 *
 * Pure text functions (isPageQuestion, splitSentences, pickAnswer) have no browser APIs, so tests can run them in Node.
 */

export interface AnswerUnit {
  text: string;
  heading: string;
  el?: Element;
  /** For a table row or cell: the first cell, which names the row. */
  label?: string;
}

export interface PageAnswerPick {
  /** Words from the page. */
  text: string;
  heading: string;
  el?: Element;
  /** Set when the answer is a table row: the first cell. A row lookup is exact, so it needs no second opinion. */
  label?: string;
  score: number;
}

const STOP = new Set(
  ("a an the and or but if then else of to in on at by for with from as is are was were be been being am do does did done have has had having it its this that these those there here i me my we our us you your he him his she her they them their " +
    "what which who whom whose when where why how can could should would will shall may might must not no nor so than too very just about into over under again once any all some such only same also s t re m d ll ve " +
    "please tell know explain describe much many long often time page site website say says get take happen give find").split(" ")
);

/** Common English word groups, so "kids" finds "children". General language only: no names from any site. */
const GROUPS = [
  "cost price fee charge pay", "child kid children", "doctor dr physician", "phone telephone call mobile", "email mail e-mail",
  "photo picture image", "buy purchase order", "begin start", "end finish stop", "car vehicle", "job career vacancy", "refund return",
  "shipping delivery postage", "located location address", "open opening", "close closed closing", "allow allowed permit permitted", "leave depart",
];

/** Rough word stem: "leaves" and "leave", "retried" and "retry" become equal. */
export function stemWord(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  let s = w;
  if (/ie[sd]$/.test(s) && s.length > 4) s = s.slice(0, -3) + "y";
  else if (/[^su]s$/.test(s)) s = s.slice(0, -1);
  if (/ing$/.test(s) && s.length > 5) s = s.slice(0, -3);
  else if (/[^e]ed$/.test(s) && s.length > 4) s = s.slice(0, -2);
  if (/([bdgklmnprt])\1$/.test(s) && !/(ll|ss)$/.test(s)) s = s.slice(0, -1);
  return s.replace(/e$/, "");
}

const GROUP_OF = new Map<string, number>();
GROUPS.forEach((g, i) => g.split(" ").forEach((w) => GROUP_OF.set(stemWord(w), i)));

const words = (t: string): string[] => t.toLowerCase().replace(/['’]s\b/g, "").match(/[\p{L}\p{N}]+/gu) || [];
export const contentWords = (t: string): string[] => words(t).filter((w) => !STOP.has(w)).map((w) => stemWord(w.replace(/^v(?=\d)/, "")));

export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  const g = GROUP_OF.get(a);
  return g !== undefined && g === GROUP_OF.get(b);
}

/** Is this a question or an "tell me about", and not a request to do something? */
export function isPageQuestion(query: string): boolean {
  const q = query.toLowerCase().replace(/[’]/g, "'").replace(/^[^\p{L}]+/u, "").replace(/^(?:(?:hey|hi|ok|okay|so|and|um+|uh+|well|please)[,\s]+)+/, "").trim();
  if (!q) return false;
  // "Can you click ...", "will you open ...": a request.
  if (/^(can|could|would|will)\s+you\s+(please\s+)?(click|press|tap|open|go|goto|navigate|scroll|show|take|add|remove|buy|order|search|find|type|fill|enter|select|set|switch|toggle|download|play|run|start|stop|help|summari[sz]e|read|book|send|delete)\b/.test(q)) return false;
  if (/^(who|what|when|where|why|how|which|whose|is|are|was|were|do|does|did|can|could|will|would|has|have|should)\b/.test(q) || /^(who|what|when|where|how)'s\b/.test(q)) return true;
  return /^(tell me|explain|describe)\b/.test(q);
}

type Kind = "money" | "count" | "duration" | "length" | "when" | "where" | "open";
const NUM = "(?:\\d[\\d,.]*[km]?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety|hundred|thousand|million|billion)";
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE = new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\b|\\b${MONTH}\\s+\\d{1,2}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`, "i");
const TYPE: Record<Exclude<Kind, "open">, RegExp> = {
  money: new RegExp(`[$€£¥₹]\\s?\\d|\\b${NUM}\\s+(?:dollars?|euros?|pounds?|rupees?|yen|cents?|usd|eur|inr|gbp)\\b|\\b(?:usd|eur|inr|gbp|rs\\.?)\\s?\\d|\\bfree\\b`, "i"),
  count: new RegExp(`\\b${NUM}\\b|\\b(?:once|twice)\\b`, "i"),
  duration: new RegExp(`\\b${NUM}\\s+(?:\\w+\\s+)?(?:seconds?|minutes?|mins?|hours?|days?|weeks?|months?|years?)\\b(?!\\s+ago)`, "i"),
  length: new RegExp(`\\b${NUM}\\s?(?:mm|cm|m|km|ft|feet|foot|inch(?:es)?|miles?|met(?:er|re)s?|kilomet(?:er|re)s?|yards?|pages?|characters?)\\b`, "i"),
  when: new RegExp(`\\b\\d{1,2}(?::\\d{2})?\\s?(?:am|pm)\\b|\\b\\d{1,2}:\\d{2}\\b|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b|\\b(?:19|20)\\d{2}\\b|${DATE.source}`, "i"),
  where: /\b(?:street|road|avenue|lane|floor|building|square|plaza|station|city|based in|located|next to|opposite|near)\b|\bat \d+/i,
};

function kindOf(q: string): Kind {
  if (/\bhow much\b|\b(price|cost|fee)s?\b/i.test(q)) return "money";
  if (/\bhow long\b/i.test(q)) return "duration";
  if (/\bhow many\b/i.test(q)) return "count";
  if (/^\W*when\b|\bwhat (?:time|day|date)\b/i.test(q)) return "when";
  if (/^\W*where\b/i.test(q)) return "where";
  return "open";
}

/** Splits at sentence ends. "Dr. Meera", "e.g. this" and "1.5" stay whole. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?。]+["')\]]*\s+(?=[\p{Lu}\p{N}"'(₹$€£])/gu)) {
    const before = text.slice(from, m.index);
    if (/(?:^|\s)(?:dr|mr|mrs|ms|prof|st|no|vs|etc|approx|e\.g|i\.e|inc|ltd|[A-Z])$/i.test(before) && m[0].startsWith(".")) continue;
    out.push(text.slice(from, m.index + m[0].length).trim());
    from = m.index + m[0].length;
  }
  if (text.slice(from).trim()) out.push(text.slice(from).trim());
  return out;
}

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n)).replace(/[,;:\s]+$/, "") + " …");

/** Picks the page text that answers the question, or null. `units` are in page order. */
export function pickAnswer(query: string, units: AnswerUnit[]): PageAnswerPick | null {
  const terms = Array.from(new Set(contentWords(query)));
  let kind = kindOf(query);
  // "How long is the bridge?" asks for a size when the page gives one for it, else for a time.
  if (/\bhow long (?:is|are)\b/i.test(query) && units.some((u) => /\blength\b|\blong\b/i.test(u.text) && TYPE.length.test(u.text))) { kind = "length"; terms.push("length"); }
  // "What does LTS mean?"
  const meaning = /\bwhat (?:does|do) .+ (?:mean|stand for)\b/i.test(query);
  if (meaning) terms.splice(0, terms.length, ...terms.filter((t) => t !== "mean" && t !== "stand"));
  if (!terms.length || !units.length) return null;

  // "Tell me about X" / "what is X": the section with that heading, else a sentence "X is ...".
  const topic = meaning || /^\W*(?:tell me (?:more )?about|describe|explain|what (?:is|are)|what's|who is|who's)\b/i.test(query) && kind === "open";
  if (topic) {
    const def = units.find((u) => { const m = u.text.match(/^(.{2,60}?)\s+(?:is|are)\s/); if (!m) return false; const s = contentWords(m[1]); return s.length > 0 && s.length <= terms.length + 2 && terms.every((t) => s.some((w) => sameWord(t, w))); });
    if (def && !/^\W*tell/i.test(query)) return { ...def, text: clip(def.text, 260), score: 1 };
    const section = units.filter((u) => { const h = contentWords(u.heading); return h.length > 0 && u.text !== u.heading && terms.every((t) => h.some((w) => sameWord(t, w))); });
    if (section.length) {
      const first = section.filter((u) => u.heading === section[0].heading);
      let text = "";
      for (const u of first) { if (text && (text + " " + u.text).length > 240) break; text += (text ? " " : "") + (/[.!?…:]$/.test(u.text) ? u.text : u.text + "."); }
      return { ...first[0], text: clip(text, 260), score: 1 };
    }
  }

  // A word that is on fewer lines tells more. The last word of an English question is usually its object ("... my dog").
  const toks = units.map((u) => ({ body: contentWords(u.text), head: contentWords(u.heading) }));
  const weight = terms.map((t, i) => {
    const df = toks.filter((k) => k.body.some((w) => sameWord(t, w))).length;
    return Math.log(1 + (units.length + 1) / (df + 1)) * (i === terms.length - 1 || /^\d/.test(t) ? 1.5 : 1);
  });
  const total = weight.reduce((a, b) => a + b, 0);
  let best: { i: number; score: number; rank: number } | null = null;
  // A number in the question names one thing ("version 24"). A line about another number is a wrong answer.
  const numbers = words(query).filter((w) => /^v?\d/.test(w)).map((w) => w.replace(/^v/, ""));
  units.forEach((u, i) => {
    if (u.text === u.heading || /\?["')\]]*$/.test(u.text)) return; // a heading or a question is not an answer
    if (numbers.some((n) => !words(u.label ?? `${u.text} ${u.heading}`).some((w) => w.replace(/^v(?=\d)/, "") === n))) return;
    if (kind !== "open" && !TYPE[kind].test(u.text)) return;
    let got = 0;
    let inBody = 0;
    terms.forEach((t, k) => {
      if (toks[i].body.some((w) => sameWord(t, w))) { got += weight[k]; inBody++; }
      else if (toks[i].head.some((w) => sameWord(t, w))) got += weight[k] * 0.7;
      // The question word already asks for a price or a place, so a price or a place counts for "cost" or "located".
      else if ((kind === "money" && sameWord(t, stemWord("cost"))) || (kind === "where" && sameWord(t, "locat"))) got += weight[k] * 0.9;
    });
    const cover = got / total;
    if (!inBody && kind === "open") return;
    if (cover < 0.5) return;
    // Of two that fit alike, the short one is the better answer, above all when it is spoken.
    const rank = cover - Math.min(0.2, u.text.length / 1500);
    if (!best || rank > best.rank + 1e-9) best = { i, score: cover, rank };
  });
  const found = best as { i: number; score: number } | null;
  if (found) return { ...units[found.i], text: clip(units[found.i].text, 260), score: found.score };

  // "When is it?" on a page with exactly one date.
  if (kind === "when" && terms.length <= 1) {
    const dated = units.filter((u) => DATE.test(u.text));
    if (dated.length === 1) return { ...dated[0], text: clip(dated[0].text, 260), score: 0.5 };
  }
  return null;
}
