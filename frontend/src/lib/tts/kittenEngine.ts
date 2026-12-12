/**
 * KittenTTS 2 nano (English) in the browser with onnxruntime-web.
 *
 * KittenML ships no browser runtime. This file runs the official ONNX graph (Apache-2.0,
 * KittenML/kitten-tts-2-nano) with the same inputs and the same chunk trimming as kittenml/kittentts2_tiny/model.py.
 *
 * TEXT FRONT END IS SIMPLIFIED (kittenText.ts): CMUdict stage only, no BART stage. Words it cannot say are returned
 * in `missing`. Audio from this file is NOT the official pipeline's output.
 *
 * Used by naturalVoice.ts (opt-in "Natural voice") and by benchmarks/voice/run_tts.mjs.
 */
import { loadOrt } from "../modelLoader.ts";
import { hasModelConsent } from "../permissions.ts";
import { cachedFetch } from "./audioUtil.ts";
import { kittenG2P, readNpz, type Lexicon } from "./kittenText.ts";

const REPO = "https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/main/";
/** Cache API store for the downloaded files (listed in memory/localData.ts MODEL_CACHES). */
export const KITTEN_CACHE = "eo-tts-kitten";
const SAMPLE_RATE = 24000;
const END_TOKEN = 10;
const GAP_S = 0.15;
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
  private lexicon: Lexicon = {};
  private pack: { data: Float32Array; shape: number[] } | null = null;
  readonly opts: { device: "wasm" | "webgpu"; weights: "int8" | "int4"; voice?: string };
  constructor(opts: { device: "wasm" | "webgpu"; weights: "int8" | "int4"; voice?: string }) {
    this.opts = opts;
  }

  async load(): Promise<void> {
    // Every download site checks consent itself (permissions.ts).
    if (!hasModelConsent("kitten-tts")) throw new Error("Permission needed to download the natural voice model");
    this.ort = await loadOrt();
    const file = this.opts.weights === "int4" ? "kitten_tts_2_nano_en_int4.onnx" : "kitten_tts_2_nano_en.onnx";
    const [model, vocab, voices, lex] = await Promise.all([
      cachedFetch(REPO + file, KITTEN_CACHE),
      cachedFetch(REPO + "vocab.json", KITTEN_CACHE),
      cachedFetch(REPO + "voices_en.npz", KITTEN_CACHE),
      cachedFetch(REPO + "g2p/cmu_misaki_us.json", KITTEN_CACHE),
    ]);
    this.vocab = JSON.parse(new TextDecoder().decode(vocab));
    this.lexicon = JSON.parse(new TextDecoder().decode(lex));
    this.pack = readNpz(voices, this.opts.voice || "eleanor");
    this.session = await this.ort.InferenceSession.create(new Uint8Array(model), { executionProviders: [this.opts.device] });
  }

  /** Simplified English G2P (see kittenText.ts). */
  g2p(text: string): { phonemes: string; missing: string[] } {
    return kittenG2P(this.lexicon, text);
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
