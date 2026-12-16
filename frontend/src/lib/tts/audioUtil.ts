/** Small audio helpers shared by the on-device TTS engines (no dependencies). */

/** 16-bit PCM mono WAV bytes from float samples in [-1, 1]. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

export interface CleanedAudio {
  audio: Float32Array;
  /** Silence cut from the start, in ms. */
  leadMs: number;
  /** Silence cut from the end, in ms. */
  trailMs: number;
}

/**
 * Checks what a voice model returned, then trims the silence at both ends.
 * THROWS when a sample is NaN or infinite, or when no sample rises above `floor`. The caller then falls back to another
 * voice. Kokoro fp16 on WebGPU gave NaN for any audio over about 2 s, and a player would have played silence.
 * Kokoro fp32 output starts with about 330 ms of silence and ends with about 450 ms, which makes a 0.8 s pause between
 * sentences when they play one after another. This keeps `padStartMs` before the first and `padEndMs` after the last
 * sample above `floor`, with a short fade at both cuts.
 */
export function cleanSynthAudio(
  raw: Float32Array,
  sampleRate: number,
  o: { floor?: number; padStartMs?: number; padEndMs?: number; fadeMs?: number } = {},
): CleanedAudio {
  const floor = o.floor ?? 0.01;
  const ms = (x: number) => Math.round((x * sampleRate) / 1000);
  let first = -1;
  let last = -1;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (!Number.isFinite(v)) throw new Error("The voice gave no usable audio (NaN)");
    if (Math.abs(v) > floor) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) throw new Error("The voice gave no usable audio (silent)");
  const s0 = Math.max(0, first - ms(o.padStartMs ?? 30));
  const s1 = Math.min(raw.length, last + 1 + ms(o.padEndMs ?? 60));
  const audio = raw.slice(s0, s1);
  const f = Math.min(ms(o.fadeMs ?? 8), Math.floor(audio.length / 4));
  for (let i = 0; i < f; i++) {
    audio[i] *= i / f;
    audio[audio.length - 1 - i] *= i / f;
  }
  return { audio, leadMs: (s0 / sampleRate) * 1000, trailMs: ((raw.length - s1) / sampleRate) * 1000 };
}

/** Splits text at sentence ends (. ! ? …) followed by white space. Keeps the end mark. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** fetch() through the Cache API, so a second visit reads from disk. Falls back to plain fetch. */
export async function cachedFetch(url: string, cacheName: string): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(cacheName);
    const hit = await cache.match(url);
    if (hit) return await hit.arrayBuffer();
  } catch {
    cache = null;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  const data = await res.arrayBuffer();
  if (cache) {
    try {
      await cache.put(url, new Response(data.slice(0), { headers: { "content-type": res.headers.get("content-type") || "application/octet-stream" } }));
    } catch {
      /* quota or private mode: keep working without the cache */
    }
  }
  return data;
}
