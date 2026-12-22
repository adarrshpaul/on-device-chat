/**
 * Speech detection with Silero VAD (onnx-community/silero-vad, MIT, 2.2 MB, CPU). It hears speech, not loudness, so a click
 * or steady noise does not start a turn. Audio never leaves the browser.
 *
 * Part of the on-device voice download: the size in modelRegistry ("whisper-base") includes this file, and the same consent covers it.
 */
import { loadOrt } from "./modelLoader.ts";
import { hasModelConsent } from "./permissions.ts";
import { cachedFetch } from "./tts/audioUtil.ts";

export const VAD_URL = "https://huggingface.co/onnx-community/silero-vad/resolve/main/onnx/model.onnx";
export const FRAME = 512; // 32 ms at 16 kHz, the only size the model takes
const CONTEXT = 64;

let loading: Promise<{ ort: any; session: any }> | null = null;

export function loadSpeechDetector(): Promise<{ ort: any; session: any }> {
  if (loading) return loading;
  if (!hasModelConsent("whisper-base")) return Promise.reject(new Error("Permission needed to download the on-device voice model"));
  loading = (async () => {
    const ort = await loadOrt();
    const file = await cachedFetch(VAD_URL, "eo-voice");
    const session = await ort.InferenceSession.create(new Uint8Array(file), { executionProviders: ["wasm"] });
    return { ort, session };
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** One microphone stream. push() takes 16 kHz mono samples of any length and calls onFrame once per 32 ms, in order. */
export class SpeechDetector {
  private rest = new Float32Array(0);
  private context = new Float32Array(CONTEXT);
  private state: any;
  private busy = false;
  private queue: Array<{ samples: Float32Array; at: number }> = [];

  private readonly model: { ort: any; session: any };
  private readonly onFrame: (probability: number, at: number) => void;
  private readonly onError: (e: unknown) => void;

  constructor(model: { ort: any; session: any }, onFrame: (probability: number, at: number) => void, onError: (e: unknown) => void) {
    this.model = model;
    this.onFrame = onFrame;
    this.onError = onError;
    this.state = new model.ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
  }

  /** `at` is the time (performance.now()) of the last sample. */
  push(samples: Float32Array, at: number): void {
    this.queue.push({ samples, at });
    if (!this.busy) void this.drain();
  }

  private async drain(): Promise<void> {
    this.busy = true;
    const { ort, session } = this.model;
    try {
      for (let job = this.queue.shift(); job; job = this.queue.shift()) {
        const all = new Float32Array(this.rest.length + job.samples.length);
        all.set(this.rest);
        all.set(job.samples, this.rest.length);
        let i = 0;
        for (; i + FRAME <= all.length; i += FRAME) {
          const input = new Float32Array(CONTEXT + FRAME);
          input.set(this.context);
          input.set(all.subarray(i, i + FRAME), CONTEXT);
          this.context = input.slice(FRAME);
          const out = await session.run({
            input: new ort.Tensor("float32", input, [1, input.length]),
            state: this.state,
            sr: new ort.Tensor("int64", BigInt64Array.from([16000n]), []),
          });
          this.state = out.stateN;
          this.onFrame(out.output.data[0] as number, job.at - (all.length - i - FRAME) / 16);
        }
        this.rest = all.slice(i);
      }
    } catch (e) {
      this.queue = [];
      this.onError(e);
    } finally {
      this.busy = false;
    }
  }
}
