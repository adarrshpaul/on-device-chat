/**
 * Kokoro-82M (English, voice af_heart) on transformers.js: the opt-in "high quality" natural voice. WebGPU.
 *
 * Port of the generate path of kokoro-js 1.2.1 (Apache-2.0, hexgrad/kokoro). kokoro-js pins transformers.js 3.x, so it
 * would load a second ONNX Runtime. This port uses the transformers.js the widget already loads.
 *
 * TEXT FRONT END = THE KITTEN WORD LIST, plus our own spelling rules for words it does not have (anyWord.ts). kokoro-js spells words with eSpeak NG, which is GPL-3.0-or-later, so this
 * file never loads it. It uses the CMU dictionary in misaki phonemes from the KittenTTS repo (kittenText.ts), the same
 * word list as the standard natural voice. A word in another script comes back in `missing` and the caller uses
 * another voice. A name that is not in the list is a guess from its spelling. The sound with this front end is not the sound of the eSpeak front end: the user rates it separately
 * (benchmarks/voice/listen, voice "kokoro32k"). Small words ("to", "of") are weak inside a sentence.
 *
 * Every output goes through cleanSynthAudio (audioUtil.ts): NaN or silent audio throws, the silence at both ends is cut.
 * benchmarks/voice/RESULTS.md and okf/facts/fact_natural_voice_candidates_20261216.md hold the measurements.
 */
import { loadTransformers } from "../modelLoader.ts";
import { hasModelConsent } from "../permissions.ts";
import { cachedFetch, cleanSynthAudio } from "./audioUtil.ts";
import { KITTEN_CACHE } from "./kittenEngine.ts";
import { sayAnyG2P, writeOut } from "./anyWord.ts";
import type { Lexicon } from "./kittenText.ts";

export const KOKORO_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
/** Cache API store for the voice file. The model files go to transformers.js's own store, "transformers-cache". */
export const KOKORO_VOICE_CACHE = "eo-tts-voices";
/** The word list is shared with the standard natural voice (same store, one copy). */
const LEXICON_URL = "https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/main/g2p/cmu_misaki_us.json";
const voiceUrl = (v: string) => `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/voices/${v}.bin`;
const SAMPLE_RATE = 24000;
/** After the trim each sentence keeps 30 ms before and 60 ms after the voice. This gap makes the pause about 150 ms. */
const GAP_S = 0.06;

export interface KokoroOptions {
  device: "webgpu" | "wasm";
  dtype: "fp32" | "q8" | "fp16" | "q4f16" | "q8f16";
  voice?: string;
  /** Benchmark only: return the model output as it is (no NaN check, no trim), so a harness can judge it. */
  raw?: boolean;
}

export interface KokoroSynth {
  audio: Float32Array;
  sampleRate: number;
  phonemes: string;
  /** Words the front end could not spell. The caller must not drop them silently. */
  missing: string[];
  g2pMs: number;
  modelMs: number;
  leadMs: number;
  trailMs: number;
}

export class KokoroEngine {
  protected model: any = null;
  protected tokenizer: any = null;
  protected tf: any = null;
  protected voiceData: Float32Array | null = null;
  protected lexicon: Lexicon | null = null;
  readonly cutLong = true;
  constructor(readonly opts: KokoroOptions) {}

  async load(progress_callback?: (e: unknown) => void): Promise<void> {
    // Every download site checks consent itself (permissions.ts).
    if (!hasModelConsent("kokoro-tts")) throw new Error("Permission needed to download the high quality voice model");
    this.tf = await loadTransformers();
    const [model, tokenizer, voice] = await Promise.all([
      this.tf.StyleTextToSpeech2Model.from_pretrained(KOKORO_MODEL_ID, { dtype: this.opts.dtype, device: this.opts.device, progress_callback }),
      this.tf.AutoTokenizer.from_pretrained(KOKORO_MODEL_ID, { progress_callback }),
      cachedFetch(voiceUrl(this.opts.voice || "af_heart"), KOKORO_VOICE_CACHE),
      this.loadFrontEnd(),
    ]);
    this.model = model;
    this.tokenizer = tokenizer;
    this.voiceData = new Float32Array(voice);
  }

  /** Loads the word list. The benchmark subclass replaces this to load eSpeak NG instead. */
  protected async loadFrontEnd(): Promise<void> {
    this.lexicon = JSON.parse(new TextDecoder().decode(await cachedFetch(LEXICON_URL, KITTEN_CACHE)));
  }

  /** Spells the text with the word list. Sync, so the caller can check `missing` before it speaks. */
  g2p(text: string): { phonemes: string; missing: string[] } {
    if (!this.lexicon) throw new Error("Kokoro is not loaded");
    return sayAnyG2P(this.lexicon, text);
  }

  /** Runs before the text is split into sentences: "Dr. Rao" must stay in one sentence. */
  prepare(text: string): string {
    return writeOut(text);
  }

  protected async toPhonemes(text: string): Promise<{ phonemes: string; missing: string[] }> {
    return this.g2p(text);
  }

  async synth(text: string, speed = 1): Promise<KokoroSynth> {
    if (!this.model || !this.voiceData) throw new Error("Kokoro is not loaded");
    const g0 = performance.now();
    const { phonemes, missing } = await this.toPhonemes(text);
    const { input_ids } = this.tokenizer(phonemes, { truncation: true });
    const g1 = performance.now();
    // One style vector per input length, as kokoro-js picks it.
    const offset = 256 * Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
    const style = this.voiceData.slice(offset, offset + 256);
    const { waveform } = await this.model({
      input_ids,
      style: new this.tf.Tensor("float32", style, [1, 256]),
      speed: new this.tf.Tensor("float32", [speed], [1]),
    });
    const g2 = performance.now();
    const rawAudio = Float32Array.from(waveform.data as ArrayLike<number>);
    if (this.opts.raw) {
      return { audio: rawAudio, sampleRate: SAMPLE_RATE, phonemes, missing, g2pMs: g1 - g0, modelMs: g2 - g1, leadMs: 0, trailMs: 0 };
    }
    const c = cleanSynthAudio(rawAudio, SAMPLE_RATE);
    return { audio: c.audio, sampleRate: SAMPLE_RATE, phonemes, missing, g2pMs: g1 - g0, modelMs: g2 - g1, leadMs: c.leadMs, trailMs: c.trailMs };
  }

  static gapSamples(): number {
    return Math.round(GAP_S * SAMPLE_RATE);
  }
}
