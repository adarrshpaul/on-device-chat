/**
 * Liquid Decision Model (on-device, quantized)
 *
 * Runs Liquid AI's LFM3-1.7B (ONNX, 4-bit, onnx-community export) in the browser through transformers.js and
 * answers multiple-choice questions ("which element should be clicked?") with a single forward pass.
 * The model is asked to answer with an option letter; probabilities are the softmax of its own
 * next-token logits restricted to those letters. No text is generated and nothing leaves the device.
 *
 * Download is ~1.09 GB (q4f16) and only starts after the user allows it (permissions.ts, scope "model:liquid-lfm3").
 * Grants given for the earlier LFM2.5 model (scope "model:liquid-lfm", 760 MB) do not carry over. WebGPU is
 * required: onnxruntime-web's WASM backend has no GatherBlockQuantized kernel for the 4-bit
 * export, and the 8-bit WASM build is ~1.5 GB. Until the model is ready, callers must use their
 * own fallback and label it as such.
 *
 * NOT YET MEASURED with LFM3. The earlier model, LFM2.5-1.2B, measured 2026-10-31 (Node, CPU, q4, 11 hand-labelled
 * goals on the demo page): 9/11 correct, ~1.1 s per decision. LFM3 must match that before this ships.
 * LFM3's chat template opens a <think> block by default; choose() passes enable_thinking: false so the first
 * generated token is the answer letter.
 * License: LFM Open License v1.0 (see README "Model licenses").
 */

import { loadTransformers } from "./modelLoader";
import { hasModelConsent } from "./permissions";

export const LIQUID_MODEL_ID = "onnx-community/LFM3-1.7B-ONNX";
export const LIQUID_MODEL_LABEL = "Liquid LFM3-1.7B (on-device, 4-bit)";

const OPTION_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export type LiquidStatus = "idle" | "loading" | "ready" | "error";

export interface LiquidProgress {
  status: LiquidStatus;
  /** 0..1 download progress while loading */
  progress: number;
  device?: "webgpu" | "wasm";
  error?: string;
}

type ProgressListener = (p: LiquidProgress) => void;

export class LiquidDecisionModel {
  /** The model id can be overridden for side-by-side evaluation (benchmarks); the widget uses the default. */
  constructor(readonly modelId: string = LIQUID_MODEL_ID) {}
  private tokenizer: any = null;
  private model: any = null;
  private transformers: any = null;
  private loadPromise: Promise<void> | null = null;
  private labelTokenIds: number[] = [];
  private state: LiquidProgress = { status: "idle", progress: 0 };
  private listeners = new Set<ProgressListener>();

  getState(): LiquidProgress {
    return this.state;
  }

  isReady(): boolean {
    return this.state.status === "ready";
  }

  onProgress(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private setState(next: Partial<LiquidProgress>) {
    this.state = { ...this.state, ...next };
    for (const l of this.listeners) l(this.state);
  }

  /** Downloads (or reads from browser cache) and initialises the model. Call from a user gesture. */
  load(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    if (!hasModelConsent("liquid-lfm3")) {
      return Promise.reject(new Error("Permission needed to download the Liquid decision model"));
    }
    this.loadPromise = (async () => {
      // navigator.gpu can exist with no usable adapter (headless, blocklisted GPUs); then use WASM.
      let hasWebGPU = false;
      try {
        hasWebGPU = Boolean(await (navigator as any).gpu?.requestAdapter());
      } catch {
        hasWebGPU = false;
      }
      if (!hasWebGPU) {
        throw new Error("this browser has no usable WebGPU adapter, which the 4-bit model needs");
      }
      const device = "webgpu" as const;
      this.setState({ status: "loading", progress: 0, device, error: undefined });

      const tf = await loadTransformers();
      this.transformers = tf;
      // Aggregate per-file progress so the bar reflects the large .onnx_data file.
      const files = new Map<string, { loaded: number; total: number }>();
      const progress_callback = (e: any) => {
        if (e?.status !== "progress" || !e.file) return;
        files.set(e.file, { loaded: e.loaded || 0, total: e.total || 0 });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        if (total > 0) this.setState({ progress: Math.min(0.99, loaded / total) });
      };

      this.tokenizer = await tf.AutoTokenizer.from_pretrained(this.modelId, { progress_callback });
      this.model = await tf.AutoModelForCausalLM.from_pretrained(this.modelId, {
        dtype: "q4f16",
        device,
        progress_callback,
      });
      this.labelTokenIds = OPTION_LABELS.map((l) => {
        const ids = this.tokenizer.encode(l, { add_special_tokens: false });
        if (ids.length !== 1) throw new Error(`Option label "${l}" is not a single token for ${this.modelId}`);
        return ids[0];
      });
      this.setState({ status: "ready", progress: 1 });
    })().catch((err: unknown) => {
      this.loadPromise = null;
      this.setState({ status: "error", error: err instanceof Error ? err.message : String(err) });
      throw err;
    });
    return this.loadPromise;
  }

  /**
   * Returns one probability per option (same order), from the model's next-token logits over
   * the option letters. Supports up to 26 options.
   */
  async choose(context: string, question: string, options: string[]): Promise<number[]> {
    if (!this.isReady()) throw new Error("Liquid decision model is not loaded");
    if (options.length === 0) return [];
    if (options.length > OPTION_LABELS.length) {
      throw new Error(`Too many options (${options.length}); maximum is ${OPTION_LABELS.length}`);
    }

    const prompt =
      `${context}\n\n${question}\n` +
      options.map((o, i) => `${OPTION_LABELS[i]}. ${o}`).join("\n") +
      `\n\nAnswer with the label only.`;
    const inputs = this.tokenizer.apply_chat_template([{ role: "user", content: prompt }], {
      add_generation_prompt: true,
      enable_thinking: false,
      return_dict: true,
    });

    // Capture the logits of the first generated position; generate() handles LFM's conv/KV cache.
    const tf = this.transformers;
    let lastLogits: Float32Array | null = null;
    class CaptureLogits extends tf.LogitsProcessor {
      _call(_ids: unknown, logits: any) {
        const t = logits.to ? logits.to("float32") : logits;
        lastLogits = Float32Array.from(t.data);
        return logits;
      }
    }
    const processors = new tf.LogitsProcessorList();
    processors.push(new CaptureLogits());
    await this.model.generate({ ...inputs, max_new_tokens: 1, do_sample: false, logits_processor: processors });
    if (!lastLogits) throw new Error("Liquid decision model returned no logits");

    const row: Float32Array = lastLogits;
    const raw = options.map((_, i) => row[this.labelTokenIds[i]]);
    const max = Math.max(...raw);
    const exps = raw.map((x) => Math.exp(x - max));
    const sum = exps.reduce((a, b) => a + b, 0) || 1;
    return exps.map((e) => e / sum);
  }
}

export const liquidDecisionModel = new LiquidDecisionModel();
