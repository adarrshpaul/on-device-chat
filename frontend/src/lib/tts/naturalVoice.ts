/**
 * "Natural voice": opt-in on-device speech output, WebGPU only. Two voices, the user picks (or turns on neither):
 *   - standard: KittenTTS 2 nano (English), about 27 MB, consent scope "model:kitten-tts"
 *   - high quality: Kokoro-82M (English), about 335 MB, consent scope "model:kokoro-tts". It is used when both are on.
 *   Both use the same simplified word list as their text front end (kittenText.ts). Neither loads eSpeak NG (GPL).
 *
 * - Voice mode with "On this device" turns the high quality voice on: that choice shows the size of both downloads
 *   (ChatInput.tsx). "Turn off" in the Profile panel is remembered, and voice mode then leaves it off.
 *   Outside voice mode nothing is downloaded until the user turns a voice on in the Profile panel.
 * - window.speechSynthesis stays the default voice and the fallback. The caller falls back when this module throws:
 *   no WebGPU, no consent, load or synth error, or a reply that contains a word the front end cannot say
 *   (MissingWordsError). The caller shows why; no word is dropped silently.
 * - Measured on one Mac (Apple M-series, Chrome 158): about 100-250 ms from the call to the first audio for a
 *   one-sentence reply (96 ms on 2026-12-10, 143-254 ms on 2026-12-12), no main-thread blocking. Heavy machine load is
 *   slower. See benchmarks/voice/RESULTS.md. The text front end is a simplified one
 *   (see kittenEngine.ts), so pronunciation is not the official KittenML pipeline's.
 */
import { MODEL_REGISTRY, formatSize, type ModelId } from "../modelRegistry.ts";
import { oneLoadAtATime } from "../modelLoader.ts";
import { ask, grantModel, hasModelConsent, isAirgap, resetDecision } from "../permissions.ts";
import { splitSentences } from "./audioUtil.ts";
import { speechPieces, type SpeechPiece } from "./speechPieces.ts";
import { KITTEN_CACHE, KittenEngine } from "./kittenEngine.ts";
import { KOKORO_MODEL_ID, KOKORO_VOICE_CACHE, KokoroEngine } from "./kokoroEngine.ts";

export type NaturalVoiceKind = "kitten" | "kokoro";
const CONSENT: Record<NaturalVoiceKind, ModelId> = { kitten: "kitten-tts", kokoro: "kokoro-tts" };

/** What speakNatural needs from an engine. */
interface SpeechEngine {
  g2p(text: string): { missing: string[] };
  /** Text changes that must happen before the split into sentences. */
  prepare?(text: string): string;
  /** The engine is slow on long sentences: cut them (speechPieces.ts). */
  cutLong?: boolean;
  synth(text: string, speed?: number): Promise<{ audio: Float32Array; sampleRate: number }>;
}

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

let engine: SpeechEngine | null = null;
let engineGapS = 0.15;
let loadedKind: NaturalVoiceKind | null = null;
/** After a failed load the next try waits this long. A large download must not restart on every spoken reply. */
const RETRY_AFTER_ERROR_MS = 60_000;
let errorKind: NaturalVoiceKind | null = null;
let errorAt = 0;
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

/** True when the given voice is allowed, or (no argument) when any voice is. */
export function naturalVoiceOn(kind?: NaturalVoiceKind): boolean {
  if (kind) return hasModelConsent(CONSENT[kind]);
  return hasModelConsent("kokoro-tts") || hasModelConsent("kitten-tts");
}
/** The voice that speaks: high quality when it is allowed, else standard, else none. */
export function activeNaturalVoice(): NaturalVoiceKind | null {
  return naturalVoiceOn("kokoro") ? "kokoro" : naturalVoiceOn("kitten") ? "kitten" : null;
}
export function getNaturalVoiceState(): NaturalVoiceState {
  return state;
}
export function onNaturalVoiceState(l: (s: NaturalVoiceState) => void): () => void {
  listeners.add(l);
  l(state);
  return () => listeners.delete(l);
}

const OFF_KEY = "eo_natural_voice_off";
/** True when voice mode should bring the high quality voice: the device can run it and the user did not turn it off. */
export async function voiceModeWantsNaturalVoice(): Promise<boolean> {
  if (isAirgap()) return false;
  try {
    if (localStorage.getItem(OFF_KEY)) return false;
  } catch {
    /* storage blocked: no stored "off" */
  }
  return naturalVoiceSupported();
}
function rememberOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch {
    /* storage blocked */
  }
}

/** Downloads (or reads from the cache) and warms up the active voice. Needs consent and WebGPU. */
export function loadNaturalVoice(onProgress?: (fraction: number) => void): Promise<void> {
  const kind = activeNaturalVoice();
  if (!kind) return Promise.reject(new Error("Natural voice is off"));
  if (loadPromise && loadedKind === kind) return loadPromise;
  if (errorKind === kind && Date.now() - errorAt < RETRY_AFTER_ERROR_MS) {
    return Promise.reject(new Error(state.error ?? "the voice failed to load a moment ago"));
  }
  loadedKind = kind;
  engine = null;
  const p: Promise<void> = (async () => {
    if (!(await naturalVoiceSupported())) throw new Error("this browser has no usable WebGPU adapter");
    setState({ status: "loading" });
    const e: SpeechEngine & { load(onProgress?: (e: unknown) => void): Promise<void> } =
      kind === "kokoro" ? new KokoroEngine({ device: "webgpu", dtype: "fp32" }) : new KittenEngine({ device: "webgpu", weights: "int8" });
    const files = new Map<string, [number, number]>();
    await oneLoadAtATime(async () => {
      await e.load((ev) => {
        const f = ev as { status?: string; file?: string; loaded?: number; total?: number };
        if (f.status !== "progress" || !f.file || !f.total) return;
        files.set(f.file, [f.loaded ?? 0, f.total]);
        const all = [...files.values()];
        onProgress?.(all.reduce((a, v) => a + v[0], 0) / all.reduce((a, v) => a + v[1], 0));
      });
      // Silent warm-up calls compile the GPU shaders, so the user's first reply is not the slow first call.
      // A one-word call alone was not enough: the next sentence-length call still took 0.8-1.0 s in fresh Chrome profiles
      // (benchmarks/voice/results/kitten-webgpu-int8.chrome.novel-*.json). The second call has a typical reply length.
      await e.synth("Ready.");
      await e.synth("I added the wireless keyboard to your cart.");
    });
    if (loadedKind !== kind) return; // turned off or switched while loading: do not install this engine
    engine = e;
    errorKind = null;
    engineGapS = (kind === "kokoro" ? KokoroEngine.gapSamples() : KittenEngine.gapSamples()) / 24000;
    setState({ status: "ready" });
  })().catch((err: unknown) => {
    if (loadedKind === kind) {
      loadPromise = null;
      loadedKind = null;
      engine = null;
      errorKind = kind;
      errorAt = Date.now();
      setState({ status: "error", error: err instanceof Error ? err.message : String(err) });
    }
    throw err;
  });
  loadPromise = p;
  return p;
}

/** Shows the standard consent card. Resolves true when the user allowed the download (now or earlier). */
export async function askNaturalVoiceConsent(kind: NaturalVoiceKind = "kitten"): Promise<boolean> {
  if (isAirgap()) return false;
  if (naturalVoiceOn(kind)) return true;
  const m = MODEL_REGISTRY[CONSENT[kind]];
  const res = await ask({
    kind: "confirm",
    scope: `model:${CONSENT[kind]}`,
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
  grantModel(CONSENT[kind], res.decision === "always" ? "always" : "once", `${m.name} download`);
  return true;
}

/** Turn on one voice: consent card, then download and warm-up. Resolves false when the user said no. */
export async function enableNaturalVoice(kind: NaturalVoiceKind = "kitten"): Promise<boolean> {
  if (!(await askNaturalVoiceConsent(kind))) return false;
  if (kind === "kokoro") rememberOff(false);
  await loadNaturalVoice();
  return true;
}

/** Deletes the files of the standard voice. The word list stays when the high quality voice still needs it. */
async function purgeKittenFiles(keepWordList: boolean): Promise<void> {
  if (!keepWordList) {
    await caches.delete(KITTEN_CACHE);
    return;
  }
  const c = await caches.open(KITTEN_CACHE);
  for (const r of await c.keys()) if (!r.url.includes("g2p/cmu_misaki_us.json")) await c.delete(r);
}

/** Turn off one voice (or both, with no argument): forget the consent, unload, and delete the downloaded files. */
export async function disableNaturalVoice(kind?: NaturalVoiceKind): Promise<void> {
  const kinds: NaturalVoiceKind[] = kind ? [kind] : ["kitten", "kokoro"];
  for (const k of kinds) resetDecision(`model:${CONSENT[k]}`);
  if (kinds.includes("kokoro")) rememberOff(true);
  stopNaturalSpeech();
  if (!kind || errorKind === kind) {
    errorKind = null;
    errorAt = 0;
  }
  if (!kind || loadedKind === kind || (state.status === "error" && errorKind === null)) {
    engine = null;
    loadPromise = null;
    loadedKind = null;
    setState({ status: "idle" });
  }
  try {
    if (kinds.includes("kokoro")) {
      await caches.delete(KOKORO_VOICE_CACHE);
      // transformers.js keeps the model files in its own store, shared with other models: delete only the Kokoro ones.
      const c = await caches.open("transformers-cache");
      for (const r of await c.keys()) if (r.url.includes(KOKORO_MODEL_ID)) await c.delete(r);
    }
    if (kinds.includes("kitten")) await purgeKittenFiles(naturalVoiceOn("kokoro"));
    else if (!naturalVoiceOn()) await caches.delete(KITTEN_CACHE); // word list: no voice needs it any more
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
  const ready = e.prepare?.(text) ?? text;
  const pieces: SpeechPiece[] = e.cutLong ? speechPieces(ready) : splitSentences(ready).map((s) => ({ text: s, pause: true }));
  const missing = [...new Set(pieces.flatMap((s) => e.g2p(s.text).missing))];
  if (missing.length) throw new MissingWordsError(missing);

  stopNaturalSpeech();
  const myGen = generation;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const gap = engineGapS;
  let at = ctx.currentTime;
  let last: AudioBufferSourceNode | null = null;
  for (const s of pieces) {
    const r = await e.synth(s.text, rate);
    if (myGen !== generation) return; // stopped while synthesizing
    const buf = ctx.createBuffer(1, r.audio.length, r.sampleRate);
    buf.copyToChannel(r.audio as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    at = Math.max(at, ctx.currentTime);
    src.start(at);
    if (!last) onFirstAudio?.();
    at += buf.duration + (s.pause ? gap : 0);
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
