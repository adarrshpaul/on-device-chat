/**
 * "Natural voice": opt-in on-device speech output with KittenTTS 2 nano (English), WebGPU only.
 *
 * - Default is OFF. Nothing is downloaded until the user turns it on in the Profile panel (consent scope
 *   "model:kitten-tts", the standard consent card with name, size, source and licence).
 * - window.speechSynthesis stays the default voice and the fallback. The caller falls back when this module throws:
 *   no WebGPU, no consent, load or synth error, or a reply that contains a word the front end cannot say
 *   (MissingWordsError). The caller shows why; no word is dropped silently.
 * - Measured on one Mac (Apple M-series, Chrome 158): about 100-250 ms from the call to the first audio for a
 *   one-sentence reply (96 ms on 2026-12-10, 143-254 ms on 2026-12-12), no main-thread blocking. Heavy machine load is
 *   slower. See benchmarks/voice/RESULTS.md. The text front end is a simplified one
 *   (see kittenEngine.ts), so pronunciation is not the official KittenML pipeline's.
 */
import { MODEL_REGISTRY, formatSize } from "../modelRegistry.ts";
import { ask, grantModel, hasModelConsent, isAirgap, resetDecision } from "../permissions.ts";
import { splitSentences } from "./audioUtil.ts";
import { KITTEN_CACHE, KittenEngine } from "./kittenEngine.ts";

export type NaturalVoiceStatus = "idle" | "loading" | "ready" | "error";
export interface NaturalVoiceState {
  status: NaturalVoiceStatus;
  error?: string;
}

export class MissingWordsError extends Error {
  readonly words: string[];
  constructor(words: string[]) {
    super(`Natural voice cannot say: ${words.join(", ")}`);
    this.words = words;
    this.name = "MissingWordsError";
  }
}

let engine: KittenEngine | null = null;
let loadPromise: Promise<void> | null = null;
let state: NaturalVoiceState = { status: "idle" };
const listeners = new Set<(s: NaturalVoiceState) => void>();
function setState(s: NaturalVoiceState) {
  state = s;
  for (const l of listeners) l(state);
}

let gpuCheck: Promise<boolean> | null = null;
/** WebGPU with a real adapter (navigator.gpu can exist with none). Cached per page view. */
export function naturalVoiceSupported(): Promise<boolean> {
  gpuCheck ??= (async () => {
    try {
      return Boolean(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter());
    } catch {
      return false;
    }
  })();
  return gpuCheck;
}

export function naturalVoiceOn(): boolean {
  return hasModelConsent("kitten-tts");
}
export function getNaturalVoiceState(): NaturalVoiceState {
  return state;
}
export function onNaturalVoiceState(l: (s: NaturalVoiceState) => void): () => void {
  listeners.add(l);
  l(state);
  return () => listeners.delete(l);
}

/** Downloads (or reads from the cache) and warms up the model. Needs consent and WebGPU. */
export function loadNaturalVoice(): Promise<void> {
  if (loadPromise) return loadPromise;
  if (!naturalVoiceOn()) return Promise.reject(new Error("Natural voice is off"));
  loadPromise = (async () => {
    if (!(await naturalVoiceSupported())) throw new Error("this browser has no usable WebGPU adapter");
    setState({ status: "loading" });
    const e = new KittenEngine({ device: "webgpu", weights: "int8" });
    await e.load();
    // Silent warm-up calls compile the GPU shaders, so the user's first reply is not the slow first call.
    // A one-word call alone was not enough: the next sentence-length call still took 0.8-1.0 s in fresh Chrome profiles
    // (benchmarks/voice/results/kitten-webgpu-int8.chrome.novel-*.json). The second call has a typical reply length.
    await e.synth("Ready.");
    await e.synth("I added the wireless keyboard to your cart.");
    engine = e;
    setState({ status: "ready" });
  })().catch((err: unknown) => {
    loadPromise = null;
    engine = null;
    setState({ status: "error", error: err instanceof Error ? err.message : String(err) });
    throw err;
  });
  return loadPromise;
}

/** Shows the standard consent card. Resolves true when the user allowed the download (now or earlier). */
export async function askNaturalVoiceConsent(): Promise<boolean> {
  if (isAirgap()) return false;
  if (naturalVoiceOn()) return true;
  const m = MODEL_REGISTRY["kitten-tts"];
  const res = await ask({
    kind: "confirm",
    scope: "model:kitten-tts",
    title: `Download ${m.name}?`,
    body: `${m.purpose}. Your browser's own voice stays available and is used when this one cannot speak a reply.`,
    facts: [
      { label: "Download", value: `${formatSize(m.sizeMB)}, once (then cached)` },
      { label: "Runs", value: m.runsOn },
      { label: "Your data", value: "Replies are turned into sound in this browser. Nothing is sent." },
      { label: "From", value: m.source },
      { label: "License", value: m.license },
    ],
    allowLabel: `Download (${formatSize(m.sizeMB)})`,
    alwaysLabel: "Download, and don't ask again",
    denyLabel: "Not now",
  });
  if (res.decision === "deny") return false;
  grantModel("kitten-tts", res.decision === "always" ? "always" : "once", `${m.name} download`);
  return true;
}

/** Turn on: consent card, then download and warm-up. Resolves false when the user said no. */
export async function enableNaturalVoice(): Promise<boolean> {
  if (!(await askNaturalVoiceConsent())) return false;
  await loadNaturalVoice();
  return true;
}

/** Turn off: forget the consent, unload, and delete the downloaded files. */
export async function disableNaturalVoice(): Promise<void> {
  resetDecision("model:kitten-tts");
  stopNaturalSpeech();
  engine = null;
  loadPromise = null;
  setState({ status: "idle" });
  try {
    await caches.delete(KITTEN_CACHE);
  } catch {
    /* Cache API blocked: nothing was stored */
  }
}

// ---- playback -----------------------------------------------------------------------------------------------

let ctx: AudioContext | null = null;
let playing: AudioBufferSourceNode[] = [];
let generation = 0;

export function stopNaturalSpeech(): void {
  generation++;
  for (const s of playing) {
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
  }
  playing = [];
}

/**
 * Speaks `text` sentence by sentence: the first sentence plays while the next one is made.
 * Throws MissingWordsError BEFORE any sound when a word cannot be said, so the caller can use the browser voice.
 * Resolves when playback ends or is stopped.
 */
/** `onFirstAudio` runs when the first sentence is handed to the audio output (used for latency marks). */
export async function speakNatural(text: string, rate = 1, onFirstAudio?: () => void): Promise<void> {
  if (!naturalVoiceOn()) throw new Error("Natural voice is off");
  await loadNaturalVoice();
  const e = engine;
  if (!e) throw new Error("Natural voice is not loaded");
  const sentences = splitSentences(text);
  const missing = [...new Set(sentences.flatMap((s) => e.g2p(s).missing))];
  if (missing.length) throw new MissingWordsError(missing);

  stopNaturalSpeech();
  const myGen = generation;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const gap = KittenEngine.gapSamples() / 24000;
  let at = ctx.currentTime;
  let last: AudioBufferSourceNode | null = null;
  for (const s of sentences) {
    const r = await e.synth(s, rate);
    if (myGen !== generation) return; // stopped while synthesizing
    const buf = ctx.createBuffer(1, r.audio.length, r.sampleRate);
    buf.copyToChannel(r.audio as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    at = Math.max(at, ctx.currentTime);
    src.start(at);
    if (!last) onFirstAudio?.();
    at += buf.duration + gap;
    playing.push(src);
    last = src;
  }
  if (!last) return;
  await new Promise<void>((resolve) => {
    last!.onended = () => resolve();
    // stopNaturalSpeech() also ends the source, which fires onended.
  });
  if (myGen === generation) playing = [];
}
