/**
 * One shared Whisper base pipeline (onnx-community/whisper-base, WebGPU, fp32) for dictation (voiceEngine.ts) and the
 * hands-free voice loop (voiceConversation.ts). Audio never leaves the browser.
 *
 * Needs the user's consent for "whisper-base" (permissions.ts); without it load() throws and nothing is fetched.
 * dtype is fixed to fp32 so the size shown in the permission prompt (modelRegistry) matches the files requested.
 */
import { loadTransformers, oneLoadAtATime } from "./modelLoader.ts";
import { hasModelConsent } from "./permissions.ts";

export const WHISPER_MODEL_ID = "onnx-community/whisper-base";

let pipe: any = null;
let loading: Promise<any> | null = null;

export function whisperReady(): boolean {
  return pipe !== null;
}

/** Download (or read from cache) and initialise Whisper. Safe to call more than once. */
export function loadWhisper(onProgress?: (fraction: number) => void, modelId: string = WHISPER_MODEL_ID): Promise<any> {
  if (pipe) return Promise.resolve(pipe);
  if (loading) return loading;
  if (!hasModelConsent("whisper-base")) {
    return Promise.reject(new Error("Permission needed to download the on-device voice model"));
  }
  loading = oneLoadAtATime(async () => {
    const transformers = await loadTransformers();
    const files = new Map<string, { loaded: number; total: number }>();
    const loaded = await transformers.pipeline("automatic-speech-recognition", modelId, {
      device: "webgpu",
      dtype: "fp32",
      progress_callback: (e: any) => {
        if (e?.status !== "progress" || !e.file) return;
        files.set(e.file, { loaded: e.loaded || 0, total: e.total || 0 });
        let got = 0;
        let total = 0;
        for (const f of files.values()) {
          got += f.loaded;
          total += f.total;
        }
        if (total > 0) onProgress?.(Math.min(0.99, got / total));
      },
    });
    // The first run compiles the GPU shaders. Do it now, not during the first sentence.
    await loaded(new Float32Array(16000));
    onProgress?.(1);
    pipe = loaded;
    return pipe;
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** Linear resample to the 16 kHz mono input Whisper expects. */
export function resampleTo16kHz(audio: Float32Array, fromRate: number): Float32Array {
  if (fromRate === 16000) return audio;
  const ratio = fromRate / 16000;
  const out = new Float32Array(Math.floor(audio.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(i0 + 1, audio.length - 1);
    out[i] = audio[i0] + (audio[i1] - audio[i0]) * (x - i0);
  }
  return out;
}

let last: Promise<unknown> = Promise.resolve();

/** Transcribe mono PCM recorded at `sampleRate`. Loads the model first if needed. One run at a time: later calls wait. */
export async function transcribe(audio: Float32Array, sampleRate: number): Promise<string> {
  const p = await loadWhisper();
  const run = last.then(() => p(resampleTo16kHz(audio, sampleRate)));
  last = run.catch(() => undefined);
  const out: any = await run;
  return (out && out.text ? String(out.text) : "").trim();
}
