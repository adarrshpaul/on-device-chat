/**
 * Model registry: the one place that names every model this widget can download, with its real download size.
 *
 * The permission prompt shows these values to the user, so they must match what is actually fetched.
 * Sizes were read from the Hugging Face file listings on 2026-11-01 for the exact files each loader requests.
 */

import { ModelTier } from "./types.ts";

export type ModelId = "liquid-lfm3" | "qwen35-reader" | "minilm" | "minilm-memory" | "smollm2" | "gemma2-webllm" | "whisper-base" | "kitten-tts" | "kokoro-tts";

export interface ModelEntry {
  id: ModelId;
  /** Name shown to the user */
  name: string;
  /** One line: what the user gets */
  purpose: string;
  /** Download size in MB (decimal) of the files the loader fetches */
  sizeMB: number;
  /** Where it runs once downloaded */
  runsOn: string;
  /** Where the weights come from */
  source: string;
  license: string;
}

export const MODEL_REGISTRY: Record<ModelId, ModelEntry> = {
  "liquid-lfm3": {
    id: "liquid-lfm3",
    name: "Liquid LFM3-1.7B",
    purpose: "Smarter clicks: picks the right element on a page",
    sizeMB: 1088, // onnx-community/LFM3-1.7B-ONNX onnx/model_q4f16.onnx + .onnx_data, 1,088 MB (HF API, 2026-12-10)
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · onnx-community/LFM3-1.7B-ONNX",
    license: "LFM Open License v1.0",
  },
  "qwen35-reader": {
    id: "qwen35-reader",
    name: "Qwen3.5-0.8B",
    purpose: "Reads the page and answers questions the fast rules cannot",
    sizeMB: 489, // onnx/model_q4f16.onnx + .onnx_data 469.9 MB + tokenizer.json 19.2 MB (HF API, 2026-12-22)
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · onnx-community/Qwen3.5-0.8B-Text-ONNX",
    license: "Apache-2.0",
  },
  "minilm-memory": {
    id: "minilm-memory",
    name: "MiniLM memory search",
    purpose: "Finds pages you visited by meaning, not only by exact words",
    sizeMB: 23, // same file as "minilm" (onnx/model_quantized.onnx 23.0 MB); a separate consent so the chat tier does not change
    runsOn: "This browser (CPU)",
    source: "Hugging Face · Xenova/all-MiniLM-L6-v2",
    license: "Apache-2.0",
  },
  minilm: {
    id: "minilm",
    name: "MiniLM search model",
    purpose: "Finds matching text and links on large pages",
    sizeMB: 23, // onnx/model_quantized.onnx 23.0 MB
    runsOn: "This browser",
    source: "Hugging Face · Xenova/all-MiniLM-L6-v2",
    license: "Apache-2.0",
  },
  smollm2: {
    id: "smollm2",
    name: "SmolLM2-135M",
    purpose: "Writes short drafts and form text offline",
    sizeMB: 182, // onnx/model_q4.onnx 182.1 MB (compactEngine loads dtype "q4")
    runsOn: "This browser",
    source: "Hugging Face · HuggingFaceTB/SmolLM2-135M-Instruct",
    license: "Apache-2.0",
  },
  "gemma2-webllm": {
    id: "gemma2-webllm",
    name: "Gemma 2 2B",
    purpose: "Longer answers, planning and code",
    sizeMB: 1493, // mlc-ai/gemma-2-2b-it-q4f16_1-MLC, all 50 files
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · mlc-ai/gemma-2-2b-it-q4f16_1-MLC",
    license: "Gemma Terms of Use",
  },
  "kitten-tts": {
    id: "kitten-tts",
    name: "KittenTTS 2 nano (English)",
    purpose: "Natural voice: reads replies aloud with a more natural voice than the browser's",
    // HF files 26.0 MB (kitten_tts_2_nano_en.onnx 17.4 + voices_en.npz 5.2 + g2p/cmu_misaki_us.json 3.4; 23.6 MB on the
    // wire, measured) + onnxruntime-web from jsDelivr 3.5 MB when no other model loaded it. benchmarks/voice/RESULTS.md
    sizeMB: 27,
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · KittenML/kitten-tts-2-nano",
    license: "Apache-2.0",
  },
  "kokoro-tts": {
    id: "kokoro-tts",
    name: "Kokoro-82M, high quality voice (English)",
    purpose: "Natural voice, high quality: a fuller, more human voice than the standard natural voice. A large download",
    // Measured 2026-12-10 on first use: 326.2 MB from Hugging Face (model.onnx fp32 325.5 + voice file + tokenizer) and
    // 5.6 MB of runtime from jsDelivr when no other model loaded it. Plus the 3.4 MB word list (g2p/cmu_misaki_us.json),
    // which the standard natural voice shares. benchmarks/voice/RESULTS.md, okf/facts/fact_natural_voice_candidates_20261216.md
    sizeMB: 335,
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · onnx-community/Kokoro-82M-v1.0-ONNX and KittenML/kitten-tts-2-nano (word list)",
    // Model and kokoro-js: Apache-2.0. The word list is the CMU dictionary in misaki phonemes. eSpeak NG (GPL-3.0) is NOT used.
    license: "Apache-2.0",
  },
  "whisper-base": {
    id: "whisper-base",
    name: "Whisper base",
    purpose: "Turns your voice into text without sending audio anywhere",
    sizeMB: 293, // encoder_model.onnx 82.5 MB + decoder_model_merged.onnx 208.5 MB (fp32) + silero-vad model.onnx 2.2 MB (HF API, 2026-12-22)
    runsOn: "This browser (WebGPU)",
    source: "Hugging Face · onnx-community/whisper-base and onnx-community/silero-vad",
    license: "MIT",
  },
};

/** Which download a model tier needs, if any. Tiers without an entry download nothing. */
export const TIER_MODEL: Partial<Record<ModelTier, ModelId>> = {
  [ModelTier.TIER_1_MINILM_ROUTER]: "minilm",
  [ModelTier.TIER_2_SMOLLM_GENERATIVE]: "smollm2",
  [ModelTier.TIER_3_GEMMA4_E2B]: "gemma2-webllm",
};

export function formatSize(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}
