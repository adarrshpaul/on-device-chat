/**
 * Kokoro-82M text-to-speech on transformers.js 4.3.2 (the runtime the widget already loads).
 *
 * Port of the generate path of kokoro-js 1.2.1 (Apache-2.0, hexgrad/kokoro): text normalisation, eSpeak NG phonemes
 * through the `phonemizer` package, Kokoro tokenizer, one style vector per input length from the voice file.
 * kokoro-js itself pins transformers.js 3.x, so it would load a second ONNX Runtime; this port avoids that.
 *
 * LICENCE NOTE: the model and kokoro-js are Apache-2.0. `phonemizer` declares Apache-2.0 but contains eSpeak NG
 * compiled to WASM, and eSpeak NG is GPL-3.0-or-later. See benchmarks/voice/RESULTS.md before shipping.
 *
 * BENCHMARK CODE (2026-12-11). Kept outside src/ on purpose: it needs `phonemizer` (eSpeak NG, GPL-3.0), which is NOT a
 * dependency of the package. To run it: `npm i --no-save phonemizer@1.2.1`, then benchmarks/voice/run_tts.mjs kokoro:<device>:<dtype>.
 */
import { loadTransformers } from "../../src/lib/modelLoader";
import { cachedFetch } from "../../src/lib/tts/audioUtil";
import { kittenG2P, type Lexicon } from "../../src/lib/tts/kittenText";

/** Lexicon G2P from the KittenTTS repo (CMU dictionary in misaki phonemes). It needs no eSpeak NG. */
const KITTEN_LEXICON_URL = "https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/main/g2p/cmu_misaki_us.json";

export const KOKORO_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const VOICE_URL = (v: string) => `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/voices/${v}.bin`;
const SAMPLE_RATE = 24000;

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

export interface SynthResult {
  audio: Float32Array;
  sampleRate: number;
  phonemes: string;
  g2pMs: number;
  modelMs: number;
  /** Words the lexicon G2P could not spell (only with g2p "kitten"). */
  missing?: string[];
}

export class KokoroEngine {
  private model: any = null;
  private tokenizer: any = null;
  private tf: any = null;
  private voiceData: Float32Array | null = null;
  constructor(readonly opts: { device: "webgpu" | "wasm"; dtype: "fp32" | "q8" | "fp16" | "q4f16" | "q8f16"; voice?: string; g2p?: "espeak" | "kitten" }) {}
  private lexicon: Lexicon | null = null;

  async load(progress_callback?: (e: any) => void): Promise<void> {
    this.tf = await loadTransformers();
    const [model, tokenizer, voice] = await Promise.all([
      this.tf.StyleTextToSpeech2Model.from_pretrained(KOKORO_MODEL_ID, { dtype: this.opts.dtype, device: this.opts.device, progress_callback }),
      this.tf.AutoTokenizer.from_pretrained(KOKORO_MODEL_ID, { progress_callback }),
      cachedFetch(VOICE_URL(this.opts.voice || "af_heart"), "eo-tts-voices"),
      this.opts.g2p === "kitten"
        ? cachedFetch(KITTEN_LEXICON_URL, "eo-tts-kitten").then((b) => { this.lexicon = JSON.parse(new TextDecoder().decode(b)); })
        : loadPhonemizer(),
    ]);
    this.model = model;
    this.tokenizer = tokenizer;
    this.voiceData = new Float32Array(voice);
  }

  async synth(text: string, speed = 1): Promise<SynthResult> {
    if (!this.model || !this.voiceData) throw new Error("Kokoro is not loaded");
    const g0 = performance.now();
    let missing: string[] | undefined;
    let phonemes: string;
    if (this.lexicon) {
      const g = kittenG2P(this.lexicon, text);
      phonemes = g.phonemes;
      missing = g.missing;
    } else {
      phonemes = await kokoroPhonemize(text);
    }
    const { input_ids } = this.tokenizer(phonemes, { truncation: true });
    const g1 = performance.now();
    const offset = 256 * Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
    const style = this.voiceData.slice(offset, offset + 256);
    const { waveform } = await this.model({
      input_ids,
      style: new this.tf.Tensor("float32", style, [1, 256]),
      speed: new this.tf.Tensor("float32", [speed], [1]),
    });
    const g2 = performance.now();
    return { audio: Float32Array.from(waveform.data), sampleRate: SAMPLE_RATE, phonemes, g2pMs: g1 - g0, modelMs: g2 - g1, missing };
  }
}
