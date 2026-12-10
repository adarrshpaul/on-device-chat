/**
 * KittenTTS 2 nano (English) in the browser with onnxruntime-web.
 *
 * KittenML ships no browser runtime. This file runs the official ONNX graph (Apache-2.0,
 * KittenML/kitten-tts-2-nano) with the same inputs and the same chunk trimming as kittenml/kittentts2_tiny/model.py.
 *
 * TEXT FRONT END IS SIMPLIFIED: the official English front end is tts_norm -> misaki lexicon -> CMUdict -> a BART G2P.
 * Only the CMUdict stage (g2p/cmu_misaki_us.json from the model repo) is used here. Words that are not in it are
 * skipped and reported in `missing`. No number normalisation beyond single digits. Function words keep full stress
 * (misaki would reduce "to" -> tə). Audio from this file is NOT the official pipeline's output.
 *
 * BENCHMARK CODE (2026-12-11). Not wired into the widget.
 */
import { loadOrt } from "../modelLoader";
import { cachedFetch } from "./audioUtil";

const REPO = "https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/main/";
const SAMPLE_RATE = 24000;
const END_TOKEN = 10;
const GAP_S = 0.15;
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** Letter names in the model's (misaki) phoneme alphabet, for acronyms such as "ANC" or "USB". */
const LETTERS: Record<string, string> = {
  a: "ˈA", b: "bˈi", c: "sˈi", d: "dˈi", e: "ˈi", f: "ˈɛf", g: "ʤˈi", h: "ˈAʧ", i: "ˈI", j: "ʤˈA", k: "kˈA", l: "ˈɛl", m: "ˈɛm",
  n: "ˈɛn", o: "ˈO", p: "pˈi", q: "kjˈu", r: "ˈɑɹ", s: "ˈɛs", t: "tˈi", u: "jˈu", v: "vˈi", w: "dˈʌbəljˌu", x: "ˈɛks", y: "wˈI", z: "zˈi",
};

/** 0 .. 999,999,999,999 in words. */
export function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e12) return String(n).split("").map((d) => ONES[Number(d)] ?? "").join(" ");
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numberToWords(n % 100) : "");
  for (const [v, w] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const) {
    if (n >= v) return numberToWords(Math.floor(n / v)) + " " + w + (n % v ? " " + numberToWords(n % v) : "");
  }
  return String(n);
}

/** Small text normaliser: prices, decimals, plain numbers, percent, ampersand. Not the official tts_norm. */
export function normalizeForKitten(text: string): string {
  return text
    .replace(/[$€£₹]\s?(\d[\d,]*)(?:\.(\d{1,2}))?/g, (_m, a: string, c?: string) => {
      const sym = _m.trim()[0];
      const unit = sym === "$" ? "dollar" : sym === "€" ? "euro" : sym === "£" ? "pound" : "rupee";
      const whole = Number(a.replace(/,/g, ""));
      const cents = c ? Number(c.padEnd(2, "0")) : 0;
      return `${numberToWords(whole)} ${unit}${whole === 1 ? "" : "s"}` + (cents ? ` and ${numberToWords(cents)} cent${cents === 1 ? "" : "s"}` : "");
    })
    .replace(/(\d+)\.(\d+)/g, (_m, a: string, b: string) => `${numberToWords(Number(a))} point ${b.split("").map((d) => ONES[Number(d)]).join(" ")}`)
    .replace(/\d{1,3}(?:,\d{3})+|\d+/g, (m) => (m.length > 12 ? m.split("").map((d) => ONES[Number(d)]).join(" ") : numberToWords(Number(m.replace(/,/g, "")))))
    .replace(/%/g, " percent")
    .replace(/&/g, " and ");
}

/** Reads one float32 .npy array from an uncompressed (stored) .npz zip. */
export function readNpz(buf: ArrayBuffer, name: string): { data: Float32Array; shape: number[] } {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let p = 0;
  while (p + 30 <= u8.length && dv.getUint32(p, true) === 0x04034b50) {
    const method = dv.getUint16(p + 8, true);
    let size = dv.getUint32(p + 18, true);
    const nameLen = dv.getUint16(p + 26, true);
    const extraLen = dv.getUint16(p + 28, true);
    const fname = new TextDecoder().decode(u8.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen + extraLen;
    if (size === 0xffffffff) {
      // zip64 extra field: [id 0x0001][len][uncompressed u64][compressed u64]
      let q = p + 30 + nameLen;
      while (q < start) {
        const id = dv.getUint16(q, true);
        const len = dv.getUint16(q + 2, true);
        if (id === 1) size = Number(dv.getBigUint64(q + 12, true));
        q += 4 + len;
      }
    }
    if (method !== 0) throw new Error(`npz entry ${fname} is compressed; only stored entries are supported`);
    if (fname === name || fname === `${name}.npy`) {
      const npy = u8.subarray(start, start + size);
      const major = npy[6];
      const hlen = major === 1 ? npy[8] | (npy[9] << 8) : new DataView(npy.buffer, npy.byteOffset + 8, 4).getUint32(0, true);
      const hstart = major === 1 ? 10 : 12;
      const header = new TextDecoder().decode(npy.subarray(hstart, hstart + hlen));
      if (!header.includes("'<f4'")) throw new Error(`npz entry ${fname}: expected float32, header ${header}`);
      const shape = (header.match(/\(([^)]*)\)/)?.[1] || "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
      const off = npy.byteOffset + hstart + hlen;
      const data = new Float32Array(npy.buffer.slice(off, off + shape.reduce((a, b) => a * b, 1) * 4));
      return { data, shape };
    }
    p = start + size;
  }
  throw new Error(`npz has no entry ${name}`);
}

export interface KittenSynth {
  audio: Float32Array;
  sampleRate: number;
  phonemes: string[];
  missing: string[];
  g2pMs: number;
  modelMs: number;
}

export class KittenEngine {
  private ort: any = null;
  private session: any = null;
  private vocab: Record<string, number> = {};
  private lexicon: Record<string, string> = {};
  private pack: { data: Float32Array; shape: number[] } | null = null;
  constructor(readonly opts: { device: "wasm" | "webgpu"; weights: "int8" | "int4"; voice?: string }) {}

  async load(): Promise<void> {
    this.ort = await loadOrt();
    const file = this.opts.weights === "int4" ? "kitten_tts_2_nano_en_int4.onnx" : "kitten_tts_2_nano_en.onnx";
    const [model, vocab, voices, lex] = await Promise.all([
      cachedFetch(REPO + file, "eo-tts-kitten"),
      cachedFetch(REPO + "vocab.json", "eo-tts-kitten"),
      cachedFetch(REPO + "voices_en.npz", "eo-tts-kitten"),
      cachedFetch(REPO + "g2p/cmu_misaki_us.json", "eo-tts-kitten"),
    ]);
    this.vocab = JSON.parse(new TextDecoder().decode(vocab));
    this.lexicon = JSON.parse(new TextDecoder().decode(lex));
    this.pack = readNpz(voices, this.opts.voice || "eleanor");
    this.session = await this.ort.InferenceSession.create(new Uint8Array(model), { executionProviders: [this.opts.device] });
  }

  private word(w: string): string | null {
    const lw = w.toLowerCase();
    if (this.lexicon[lw]) return this.lexicon[lw];
    if (lw.endsWith("'s") && this.lexicon[lw.slice(0, -2)]) {
      const stem = this.lexicon[lw.slice(0, -2)];
      const last = stem[stem.length - 1];
      return stem + ("ptkfθ".includes(last) ? "s" : "szʃʒʧʤ".includes(last) ? "ᵻz" : "z");
    }
    if (lw.includes("-")) {
      const parts = lw.split("-").filter(Boolean).map((p) => this.word(p));
      return parts.every(Boolean) ? parts.join(" ") : null;
    }
    return null;
  }

  /**
   * A word the lexicon does not have: camelCase parts ("EdgeOperator"), an all-capitals acronym spelled out ("ANC"),
   * or two lexicon words joined ("smartwatch"). Returns null when none of these works (the BART stage is not ported).
   */
  private guess(w: string): string | null {
    const camel = w.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ");
    if (camel.length > 1) {
      const parts = camel.map((p) => this.word(p) ?? this.guess(p));
      if (parts.every(Boolean)) return parts.join(" ");
    }
    if (/^[A-Z]{2,5}s?$/.test(w)) return w.replace(/s$/, "").toLowerCase().split("").map((c) => LETTERS[c]).join(" ") + (w.endsWith("s") ? "z" : "");
    const lw = w.toLowerCase();
    for (let i = lw.length - 3; i >= 3; i--) {
      const a = this.word(lw.slice(0, i));
      const b = a && this.word(lw.slice(i));
      if (a && b) return `${a} ${b}`;
    }
    return null;
  }

  /** Simplified English G2P (CMUdict stage only). Punctuation sticks to the word before it, as misaki writes it. */
  g2p(text: string): { phonemes: string; missing: string[] } {
    const out: string[] = [];
    const missing: string[] = [];
    const clean = normalizeForKitten(text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/’/g, "'"));
    for (const m of clean.matchAll(/(\d)|([A-Za-z][A-Za-z'-]*)|([;:,.!?—…])/g)) {
      if (m[1]) out.push(this.word(ONES[Number(m[1])]) || "");
      else if (m[2]) {
        const w = m[2].replace(/^[-']+|[-']+$/g, "");
        const ps = this.word(w) ?? this.guess(w);
        if (ps) out.push(ps);
        else missing.push(m[2]);
      } else if (m[3] && out.length) out[out.length - 1] += m[3];
    }
    return { phonemes: out.filter(Boolean).join(" "), missing };
  }

  private async chunk(phonemes: string, keepStart: boolean, speed: number): Promise<Float32Array> {
    const ids = [0];
    for (const ch of phonemes) {
      if (ch in this.vocab) ids.push(this.vocab[ch]);
      else if ("()".includes(ch)) ids.push(this.vocab[","]);
    }
    ids.push(END_TOKEN, 0);
    const [rows, dim] = this.pack!.shape;
    const row = Math.min(ids.length - 1, rows - 1);
    const style = this.pack!.data.slice(row * dim, row * dim + dim);
    const ort = this.ort;
    const out = await this.session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      style: new ort.Tensor("float32", style, [1, dim]),
      speed: new ort.Tensor("float32", Float32Array.from([speed]), [1]),
    });
    const names = this.session.outputNames;
    const wavT = out[names[0]];
    const durT = out[names[1]];
    let w = Float32Array.from(wavT.data as Float32Array, (x) => Math.max(-1, Math.min(1, x)));
    const dur = Array.from(durT.data as ArrayLike<number | bigint>, Number);
    const total = dur.reduce((a, b) => a + b, 0);
    const spf = Math.max(1, Math.round(w.length / Math.max(total, 1)));
    const lead = keepStart ? 0 : Math.max(0, dur[0] - 1) * spf;
    const trail = Math.max(0, dur[dur.length - 1] - 1) * spf;
    if (lead + trail + spf < w.length) w = w.slice(lead, w.length - trail);
    const f = Math.min(120, Math.floor(w.length / 8));
    for (let i = 0; i < f; i++) {
      w[i] *= i / (f - 1 || 1);
      w[w.length - 1 - i] *= i / (f - 1 || 1);
    }
    return w;
  }

  /** One G2P call and one model call for the whole text (the official front end also uses one chunk up to 350 phonemes). */
  async synth(text: string, speed = 1): Promise<KittenSynth> {
    if (!this.session) throw new Error("Kitten is not loaded");
    const g0 = performance.now();
    const { phonemes, missing } = this.g2p(text);
    const g1 = performance.now();
    const audio = await this.chunk(phonemes, true, speed);
    const g2 = performance.now();
    return { audio, sampleRate: SAMPLE_RATE, phonemes: [phonemes], missing, g2pMs: g1 - g0, modelMs: g2 - g1 };
  }

  static gapSamples(): number {
    return Math.round(GAP_S * SAMPLE_RATE);
  }
}
