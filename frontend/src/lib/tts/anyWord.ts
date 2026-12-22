/**
 * Lets the Kokoro voice say every English-script word. The word list (kittenText.ts) misses names, short forms and codes.
 * Before this file one such word sent the whole reply to the browser's voice.
 *
 * The result for a name ("Uluru") is a guess from spelling rules, not a dictionary entry: it can be stressed wrongly.
 * Words in another script are not guessed. They stay in `missing`, so the caller uses the browser's voice.
 */
import { kittenG2P, lexWord, LETTERS, numberToWords, type Lexicon } from "./kittenText.ts";

const SHORT: Record<string, string> = {
  dr: "doctor", mr: "mister", mrs: "missus", ms: "miz", prof: "professor", st: "saint", vs: "versus", etc: "et cetera", approx: "approximately",
  jan: "January", feb: "February", apr: "April", aug: "August", sept: "September", oct: "October", nov: "November", dec: "December",
};
const UNITS: Record<string, string> = { km: "kilometers", cm: "centimeters", mm: "millimeters", kg: "kilograms", ft: "feet", mb: "megabytes", gb: "gigabytes", tb: "terabytes", kb: "kilobytes", mph: "miles per hour", hr: "hours", hrs: "hours", mins: "minutes", secs: "seconds" };
const ORDINAL: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

function ordinal(n: number): string {
  const words = numberToWords(n);
  return words.replace(/[a-z]+$/, (w) => ORDINAL[w] ?? (w.endsWith("y") ? w.slice(0, -1) + "ieth" : w + "th"));
}

/** Writes out short forms, units, ordinals and times. Runs before the text is split into sentences ("Dr. Rao" is one sentence). */
export function writeOut(text: string): string {
  return text
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof|St|Jan|Feb|Apr|Aug|Sept|Oct|Nov|Dec|approx|vs)\.(?=\s)/gi, (_m, w: string) => SHORT[w.toLowerCase()])
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof)(?=\s+[A-Z])/g, (w) => SHORT[w.toLowerCase()])
    .replace(/\betc\b\.?/gi, "et cetera")
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, h: string, m: string) => `${h} ${m === "00" ? "" : m[0] === "0" ? `oh ${m[1]}` : m}`.trim())
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_m, n: string) => ordinal(Number(n)))
    .replace(/(\d)\s?(km|cm|mm|kg|ft|mb|gb|tb|kb|mph|hrs?|mins|secs)\b/gi, (_m, d: string, u: string) => `${d} ${UNITS[u.toLowerCase()]}`)
    .replace(/(\d)\s?([ap])\.?m\b\.?/gi, (_m, d: string, h: string) => `${d} ${h.toLowerCase() === "a" ? "Ayem" : "PM"}`)
    .replace(/([A-Za-z])(?=\d)|(\d)(?=[A-Za-z])/g, "$& "); // "v20" is "v 20"
}

/** Spelling rules, longest first. Vowels carry a mark (*) that becomes the stress. */
const RULES: [RegExp, string][] = [
  [/^tion/, "ʃən"], [/^sion/, "ʒən"], [/^tch/, "ʧ"], [/^sch/, "sk"], [/^igh/, "*I"], [/^eau/, "*O"], [/^ch/, "ʧ"], [/^sh/, "ʃ"], [/^th/, "θ"],
  [/^ph/, "f"], [/^wh/, "w"], [/^ck/, "k"], [/^ng$/, "ŋ"], [/^ng(?=[^aeiouy])/, "ŋ"], [/^qu/, "kw"], [/^gh/, "ɡ"], [/^kn/, "n"], [/^wr/, "ɹ"], [/^dge?/, "ʤ"],
  [/^ee|^ea|^ie/, "*i"], [/^oo|^ou(?=[^stdn])/, "*u"], [/^ou|^ow(?=.)/, "*W"], [/^ow$/, "*O"], [/^oa/, "*O"], [/^ai|^ay|^ei|^ey(?=.)/, "*A"], [/^ey$/, "*i"], [/^oi|^oy/, "*Y"],
  [/^au|^aw/, "*ɔ"], [/^ar(?![aeiou])/, "*ɑɹ"], [/^or(?![aeiou])/, "*ɔɹ"], [/^(?:er|ir|ur)(?![aeiou])/, "*ɜɹ"],
  [/^a(?=[^aeiouywxh]e$)/, "*A"], [/^i(?=[^aeiouywx]e$)/, "*I"], [/^o(?=[^aeiouywx]e$)/, "*O"], [/^u(?=[^aeiouywx]e$)/, "*u"], [/^e$/, ""],
  [/^a$/, "ə"], [/^i$/, "*i"], [/^o$/, "*O"], [/^u$/, "*u"], [/^y$/, "*i"], [/^a(?=[^aeiou][aeiouy])/, "*ɑ"], [/^i(?=[aeiou])/, "*i"], [/^o(?=[^aeiou][aeiouy])/, "*O"],
  [/^u(?=[^aeiou][aeiouy])/, "*u"], [/^a/, "*æ"], [/^e/, "*ɛ"], [/^i/, "*ɪ"], [/^o/, "*ɑ"], [/^u/, "*ʌ"],
  [/^c(?=[eiy])/, "s"], [/^c/, "k"], [/^g(?=[eiy])/, "ʤ"], [/^g/, "ɡ"], [/^j/, "ʤ"], [/^r/, "ɹ"], [/^x/, "ks"], [/^y(?=[aeiou])/, "j"], [/^y/, "*ɪ"], [/^q/, "k"], [/^h$/, ""],
  [/^[bdfhklmnpstvwz]/, "$"],
];

const spell = (w: string) => w.toLowerCase().split("").map((c) => LETTERS[c]).filter(Boolean).join(" ");

/** A word the word list does not have. Letters when it cannot be read as a word ("npm"), else the spelling rules. */
export function guessAnyWord(lex: Lexicon, word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return "";
  if (w.length === 1 || !/[aeiouy]/.test(w)) return spell(w);
  // Capitals inside: read the parts ("SQLite" is S Q L + ite, "mwSw" is m w + S w).
  const parts = word.match(/[A-Z]{2,}(?![a-z])|[A-Z]{2,}(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+/g) ?? [word];
  if (parts.length > 1) return parts.map((p) => (/^[A-Z]+$/.test(p) ? spell(p) : (lexWord(lex, p) ?? guessAnyWord(lex, p)))).join(" ");
  // A known word with an ending ("specialises" is not listed, "specialise" can be).
  for (const [end, sound] of [["ing", "ɪŋ"], ["ed", "d"], ["s", "z"], ["ly", "li"]] as const) {
    const stem = w.endsWith(end) && w.length - end.length > 2 ? w.slice(0, -end.length) : "";
    const known = stem && (lexWord(lex, stem) ?? lexWord(lex, stem + "e") ?? (end === "s" ? null : lexWord(lex, stem.replace(/(.)\1$/, "$1"))));
    if (known) return known + (end === "ed" && /[td]$/.test(known) ? "ᵻd" : sound);
  }
  if (w.includes("is") && lexWord(lex, w.replace(/is(?=e|ing|ation)/, "iz"))) return lexWord(lex, w.replace(/is(?=e|ing|ation)/, "iz"))!;
  let rest = w.replace(/([^aeiou])\1/g, "$1");
  let out = "";
  while (rest) {
    const hit = RULES.find(([re]) => re.test(rest));
    const m = hit && rest.match(hit[0]);
    if (!hit || !m) {
      rest = rest.slice(1);
      continue;
    }
    out += hit[1] === "$" ? m[0] : hit[1];
    rest = rest.slice(m[0].length);
  }
  // Stress on the last vowel but one, the usual place in names.
  const vowels = [...out.matchAll(/\*/g)].map((m) => m.index!);
  const stressed = vowels[Math.max(0, vowels.length - 2)];
  return [...out].map((c, i) => (c !== "*" ? c : i === stressed ? "ˈ" : "")).join("");
}

/** Small words are weak inside a sentence. The word list gives them full stress ("to" sounded like "too"). */
const WEAK = new Set("a an the and or but of to for from at in on is are was were be can you your it its this that as with by if my me i".split(" "));

/** Phonemes for Kokoro. `missing` holds only words in another script. */
export function sayAnyG2P(lex: Lexicon, text: string): { phonemes: string; missing: string[] } {
  const plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\u2019/g, "'");
  const missing = [...new Set((plain.match(/[\p{L}\p{M}]+/gu) ?? []).filter((w) => /[^A-Za-z]/.test(w)))];
  const words = writeOut(plain).match(/[A-Za-z][A-Za-z'-]*|[$€£₹]?\d[\d,.]*\d|[$€£₹]?\d|[%&]|[;:,.!?\u2014\u2026]/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^[;:,.!?\u2014\u2026]$/.test(w)) {
      if (out.length) out[out.length - 1] += w;
      continue;
    }
    const lw = w.toLowerCase();
    const next = words[i + 1] ?? "";
    const inside = /^[A-Za-z\d$€£₹]/.test(next);
    if (inside && WEAK.has(lw)) {
      const vowelNext = /^[aeiou]/i.test(next);
      if (lw === "to") out.push(vowelNext ? "tu" : "tə");
      else if (lw === "the") out.push(vowelNext ? "ði" : "ðə");
      else out.push((lexWord(lex, lw) ?? "").replace(/[ˈˌ]/g, ""));
      continue;
    }
    if (w === "Ayem") {
      out.push("ˈA ˈɛm");
      continue;
    }
    const r = kittenG2P(lex, w);
    if (!r.missing.length) {
      if (r.phonemes) out.push(r.phonemes);
      continue;
    }
    for (const part of w.split("-")) {
      const bare = part.replace(/^'+|'+$/g, "");
      if (bare) out.push(lexWord(lex, bare) ?? guessAnyWord(lex, bare));
    }
  }
  return { phonemes: out.filter(Boolean).join(" "), missing };
}
