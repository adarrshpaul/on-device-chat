/**
 * Lazy loader for the GrafeoDB lite WASM engine (@grafeo-db/wasm-lite 0.6.2, Apache-2.0).
 *
 * The standalone widget is an IIFE, so the bundler cannot import the .wasm file. The engine ships as a
 * separate asset folder `grafeo/` next to the widget script and loads only on the first memory read or write.
 * If loading fails (missing files, CSP without 'wasm-unsafe-eval', no WebAssembly), the caller gets the
 * error. There is no silent fallback: the UI must show "Graph memory unavailable".
 */

/* The widget script URL, captured while the IIFE evaluates (document.currentScript is null later). */
const capturedScriptSrc: string | null =
  typeof document !== "undefined" ? ((document.currentScript as HTMLScriptElement | null)?.src || null) : null;

export interface GrafeoDatabase {
  execute(query: string): unknown;
  executeWithParams(query: string, params: unknown): unknown;
  exportSnapshotSigned(key: Uint8Array): Uint8Array;
  nodeCount(): number;
  edgeCount(): number;
  free?(): void;
}
export interface GrafeoModule {
  Database: {
    new (): GrafeoDatabase;
    importSnapshotSigned(data: Uint8Array, key: Uint8Array, options?: object | null): GrafeoDatabase;
    version(): string;
  };
}

export const GRAFEO_VERSION = "0.6.2";

/** Base URL of the grafeo/ asset folder. Override with window.EO_GRAFEO_BASE. */
export function grafeoAssetBase(): string {
  const w = typeof window !== "undefined" ? (window as unknown as { EO_GRAFEO_BASE?: string }) : undefined;
  if (w?.EO_GRAFEO_BASE) return w.EO_GRAFEO_BASE.endsWith("/") ? w.EO_GRAFEO_BASE : w.EO_GRAFEO_BASE + "/";
  if (capturedScriptSrc) return new URL("grafeo/", capturedScriptSrc).href;
  return new URL("/grafeo/", typeof location !== "undefined" ? location.href : "http://localhost/").href;
}

export function grafeoCacheBuster(): string {
  const params = new URLSearchParams();
  if (capturedScriptSrc) { try { const v = new URL(capturedScriptSrc).searchParams.get("v"); if (v) params.set("v", v); } catch { /* bad src */ } }
  params.set("grafeo", GRAFEO_VERSION);
  return "?" + params.toString();
}

let loading: Promise<GrafeoModule> | null = null;

export function loadGrafeo(base = grafeoAssetBase()): Promise<GrafeoModule> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof WebAssembly === "undefined") throw new Error("WebAssembly is not available in this browser");
    // Carry the widget script's cache buster (?v=...) plus the engine version, so a new deploy never pairs a new
    // widget with an engine file that a browser or edge cache still holds from an older deploy.
    const bust = grafeoCacheBuster();
    const glueUrl = new URL("grafeo_wasm_bg.js" + bust, base).href;
    const wasmUrl = new URL("grafeo_wasm_bg.wasm" + bust, base).href;
    // Native dynamic import of the wasm-bindgen glue (an ES module). Kept out of the bundle on purpose.
    const glue = (await import(/* @vite-ignore */ glueUrl)) as Record<string, unknown> & {
      __wbg_set_wasm(exports: unknown): void;
    };
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Grafeo engine not found at ${wasmUrl} (HTTP ${res.status})`);
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, { "./grafeo_wasm_bg.js": glue as WebAssembly.ModuleImports });
    glue.__wbg_set_wasm(instance.exports);
    const start = (instance.exports as Record<string, unknown>).__wbindgen_start;
    if (typeof start === "function") (start as () => void)();
    return glue as unknown as GrafeoModule;
  })();
  loading.catch(() => {
    loading = null; // allow a retry after an error
  });
  return loading;
}
