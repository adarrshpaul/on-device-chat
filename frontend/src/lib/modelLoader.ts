/**
 * Runtime loaders for the optional heavy ML libraries (transformers.js, WebLLM, onnxruntime-web).
 *
 * They are not npm dependencies: transformers.js alone brings a 288 MB server engine that a browser widget never uses.
 * Both builds import a pinned ESM URL, and only when a model is about to load. An app that must not use a CDN passes
 * its own URL or an import function to configureModelLoader().
 *
 * If the import fails, the error propagates to the caller and is shown to the user — there is no
 * silent substitute.
 */
const DEFAULT_TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
const DEFAULT_WEBLLM_URL = "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.85/+esm";
const DEFAULT_ORT_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.all.bundle.min.mjs";

/** A URL of an ES module, or a function that imports it, e.g. `() => import("@huggingface/transformers")`. */
export type LibrarySource = string | (() => Promise<unknown>);
const urls: { transformers: LibrarySource; webllm: LibrarySource; ort: LibrarySource } = { transformers: DEFAULT_TRANSFORMERS_URL, webllm: DEFAULT_WEBLLM_URL, ort: DEFAULT_ORT_URL };

/** Call this before the widget loads a model. */
export function configureModelLoader(opts: { transformers?: LibrarySource; webllm?: LibrarySource; ort?: LibrarySource; transformersUrl?: string; webllmUrl?: string; ortUrl?: string }) {
  urls.transformers = opts.transformers ?? opts.transformersUrl ?? urls.transformers;
  urls.webllm = opts.webllm ?? opts.webllmUrl ?? urls.webllm;
  urls.ort = opts.ort ?? opts.ortUrl ?? urls.ort;
}

const load = (from: LibrarySource): Promise<any> => (typeof from === "string" ? import(/* webpackIgnore: true */ /* @vite-ignore */ from) : from());
const nameOf = (from: LibrarySource): string => (typeof from === "string" ? from : "the function given to configureModelLoader");

let transformersPromise: Promise<any> | null = null;

export function loadTransformers(): Promise<any> {
  const w = typeof window !== "undefined" ? (window as any) : null;
  if (w?.transformers?.pipeline) return Promise.resolve(w.transformers);
  if (!transformersPromise) {
    transformersPromise = load(urls.transformers).catch((e: unknown) => {
      transformersPromise = null; // allow retry
      throw new Error(`Could not load transformers.js (${nameOf(urls.transformers)}): ${e instanceof Error ? e.message : String(e)}`);
    });
  }
  return transformersPromise;
}

let webllmPromise: Promise<any> | null = null;

export function loadWebLLM(): Promise<any> {
  const w = typeof window !== "undefined" ? (window as any) : null;
  if (w?.webllm?.CreateMLCEngine) return Promise.resolve(w.webllm);
  if (!webllmPromise) {
    webllmPromise = load(urls.webllm).catch((e: unknown) => {
      webllmPromise = null;
      throw new Error(`Could not load WebLLM (${nameOf(urls.webllm)}): ${e instanceof Error ? e.message : String(e)}`);
    });
  }
  return webllmPromise;
}

let ortPromise: Promise<any> | null = null;

export function loadOrt(): Promise<any> {
  const w = typeof window !== "undefined" ? (window as any) : null;
  if (w?.ort?.InferenceSession) return Promise.resolve(w.ort);
  if (!ortPromise) {
    ortPromise = load(urls.ort)
      .then((m) => m.default || m)
      .catch((e: unknown) => {
        ortPromise = null;
        if (w?.ort?.InferenceSession) return w.ort;
        throw new Error(`Could not load onnxruntime-web: ${e instanceof Error ? e.message : String(e)}`);
      });
  }
  return ortPromise;
}

/**
 * Downloads the files of a model into the browser cache that transformers.js reads, without a session. A large optional model does this
 * before it takes its turn in oneLoadAtATime(), so its download does not hold back another model (voice mode waited 33 s for it).
 * Low network priority: a model that the user waits for goes first. It throws when a download fails, `signal` stops it, or no data arrives for `quietMs`.
 */
export async function downloadModel(t: any, modelId: string, dtype: string, onProgress: (fraction: number) => void, signal?: AbortSignal, quietMs = 30000): Promise<void> {
  if (!t.env.useBrowserCache || typeof caches === "undefined") return; // no cache to fill: from_pretrained downloads the files itself
  const cache = await caches.open(t.env.cacheKey);
  const url = (f: string) => `${t.env.remoteHost.replace(/\/$/, "")}/${t.env.remotePathTemplate.replace("{model}", modelId).replace("{revision}", "main").replace(/\/$/, "")}/${f}`;
  const files: string[] = await t.ModelRegistry.get_files(modelId, { dtype, device: "webgpu" });
  const missing: string[] = []; for (const f of files) if (!(await cache.match(url(f)))) missing.push(f);
  const size = new Map<string, [number, number]>();
  const quiet = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(new Error("the download stopped, check the connection")), quietMs); };
  const outside = () => quiet.abort(signal?.reason); if (signal?.aborted) outside(); signal?.addEventListener("abort", outside, { once: true });
  if (missing.length) alive();
  try { await Promise.all(missing.map(async (f) => {
    const r = await fetch(url(f), { signal: quiet.signal, priority: "low" } as RequestInit);
    if (r.status === 404) return; // an optional file
    if (!r.ok || !r.body) throw new Error(`download of ${f} failed (${r.status})`);
    size.set(f, [0, +(r.headers.get("content-length") || 0)]);
    const counted = r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, c) { alive(); const s = size.get(f)!; s[0] += chunk.byteLength; let a = 0, b = 0; for (const [x, y] of size.values()) { a += x; b += Math.max(x, y); } onProgress(b ? a / b : 0); c.enqueue(chunk); } }));
    await cache.put(url(f), new Response(counted, { headers: r.headers }));
  })); } finally { clearTimeout(timer); quiet.abort(); signal?.removeEventListener("abort", outside); } // one failed file stops the others
}

let loading: Promise<unknown> = Promise.resolve();
/**
 * Runs model loads (download, session, warm-up) one after the other. A warm-up of one model during the session set-up of
 * another crashed the shared ONNX Runtime ("memory access out of bounds") in 2 of 7 starts of voice mode, and the load never ended.
 */
export function oneLoadAtATime<T>(load: () => Promise<T>): Promise<T> {
  const next = loading.then(load, load);
  loading = next.catch(() => undefined);
  return next;
}
