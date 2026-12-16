/**
 * BENCHMARK ONLY: the Kokoro engine with the eSpeak NG front end, for benchmarks/voice/run_tts.mjs.
 *
 * The shipping engine is src/lib/tts/kokoroEngine.ts (word list front end, no eSpeak). This subclass adds the kokoro-js
 * front end: text normalisation and eSpeak NG phonemes through the `phonemizer` package. `phonemizer` declares
 * Apache-2.0 but contains eSpeak NG compiled to WASM, and eSpeak NG is GPL-3.0-or-later, so it is NOT a dependency of
 * the package and this file stays outside src/. To run it: `npm i --no-save phonemizer@1.2.1`, then
 * benchmarks/voice/run_tts.mjs kokoro:<device>:<dtype>[:espeak|:kitten]. See okf/facts/fact_natural_voice_candidates_20261216.md.
 *
 * It returns the model output raw (no NaN check, no trim), so the harness can mark an invalid run.
 */
import { KokoroEngine as ShippingKokoroEngine, KOKORO_MODEL_ID, type KokoroOptions } from "../../src/lib/tts/kokoroEngine";

export { KOKORO_MODEL_ID };

function splitNum(e: string): string {
  if (e.includes(".")) return e;
  if (e.includes(":")) {
    const [a, t] = e.split(":").map(Number);
    return t === 0 ? `${a} o'clock` : t < 10 ? `${a} oh ${t}` : `${a} ${t}`;
  }
  const a = parseInt(e.slice(0, 4), 10);
  if (a < 1100 || a % 1000 < 10) return e;
  const t = e.slice(0, 2);
  const r = parseInt(e.slice(2, 4), 10);
  const s = e.endsWith("s") ? "s" : "";
  if (a % 1000 >= 100 && a % 1000 <= 999) {
    if (r === 0) return `${t} hundred${s}`;
    if (r < 10) return `${t} oh ${r}${s}`;
  }
  return `${t} ${r}${s}`;
}

function flipMoney(e: string): string {
  const unit = e[0] === "$" ? "dollar" : "pound";
  if (isNaN(Number(e.slice(1)))) return `${e.slice(1)} ${unit}s`;
  if (!e.includes(".")) return `${e.slice(1)} ${unit}${e.slice(1) === "1" ? "" : "s"}`;
  const [b, c] = e.slice(1).split(".");
  const d = parseInt(c.padEnd(2, "0"), 10);
  const cents = e[0] === "$" ? (d === 1 ? "cent" : "cents") : d === 1 ? "penny" : "pence";
  return `${b} ${unit}${b === "1" ? "" : "s"} and ${d} ${cents}`;
}

function pointNum(e: string): string {
  const [a, b] = e.split(".");
  return `${a} point ${b.split("").join(" ")}`;
}

export function normalizeText(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/«/g, "“")
    .replace(/»/g, "”")
    .replace(/[“”]/g, '"')
    .replace(/\(/g, "«")
    .replace(/\)/g, "»")
    .replace(/[^\S \n]/g, " ")
    .replace(/  +/, " ")
    .replace(/(?<=\n) +(?=\n)/g, "")
    .replace(/\bD[Rr]\.(?= [A-Z])/g, "Doctor")
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, "Mister")
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, "Miss")
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, "Mrs")
    .replace(/\betc\.(?! [A-Z])/gi, "etc")
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, splitNum)
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, flipMoney)
    .replace(/\d*\.\d+/g, pointNum)
    .replace(/(?<=\d)-(?=\d)/g, " to ")
    .replace(/(?<=\d)S/g, " S")
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, "s")
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, "-"))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, "-")
    .trim();
}

const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCT_RE = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}]+\\s*)+`, "g");

let phonemizePromise: Promise<(t: string, lang: string) => Promise<string[]>> | null = null;
function loadPhonemizer() {
  // eSpeak NG (GPL-3.0) in WASM, loaded only when Kokoro is used.
  phonemizePromise ??= import("phonemizer").then((m: any) => m.phonemize);
  return phonemizePromise;
}

/** Text -> Kokoro phoneme string (American English), as kokoro-js does it. */
export async function kokoroPhonemize(text: string): Promise<string> {
  const phonemize = await loadPhonemizer();
  const t = normalizeText(text);
  const parts: { match: boolean; text: string }[] = [];
  let last = 0;
  for (const m of t.matchAll(PUNCT_RE)) {
    if (last < m.index!) parts.push({ match: false, text: t.slice(last, m.index) });
    if (m[0].length > 0) parts.push({ match: true, text: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < t.length) parts.push({ match: false, text: t.slice(last) });
  const out = (await Promise.all(parts.map(async (p) => (p.match ? p.text : (await phonemize(p.text, "en-us")).join(" "))))).join("");
  return out
    .replace(/kəkˈoːɹoʊ/g, "kˈoʊkəɹoʊ")
    .replace(/kəkˈɔːɹəʊ/g, "kˈəʊkəɹəʊ")
    .replace(/ʲ/g, "j")
    .replace(/r/g, "ɹ")
    .replace(/x/g, "k")
    .replace(/ɬ/g, "l")
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, " ")
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, "z")
    .replace(/(?<=nˈaɪn)ti(?!ː)/g, "di")
    .trim();
}

export class KokoroEngine extends ShippingKokoroEngine {
  private readonly mode: "espeak" | "kitten";
  constructor(opts: Omit<KokoroOptions, "raw"> & { g2p?: "espeak" | "kitten" }) {
    super({ ...opts, raw: true });
    this.mode = opts.g2p === "kitten" ? "kitten" : "espeak";
  }

  protected override async loadFrontEnd(): Promise<void> {
    if (this.mode === "kitten") await super.loadFrontEnd();
    else await loadPhonemizer();
  }

  protected override async toPhonemes(text: string): Promise<{ phonemes: string; missing: string[] }> {
    if (this.mode === "kitten") return super.toPhonemes(text);
    return { phonemes: await kokoroPhonemize(text), missing: [] };
  }
}
