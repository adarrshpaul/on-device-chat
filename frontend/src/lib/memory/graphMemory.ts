/**
 * Browser wrapper of GraphCore: lazy-loads GrafeoDB, keeps one database per profile, and persists it as a
 * signed snapshot in IndexedDB (the 32-byte key is in the same IndexedDB). Status is public so the UI can say
 * "loading", "ready" or "unavailable: <reason>". No silent fallback when the engine cannot load.
 */
import { GraphCore, type PageObservation } from "./graphCore";
import { loadGrafeo, GRAFEO_VERSION, type GrafeoModule } from "./grafeoLoader";
import { idbDelete, idbGet, idbPut } from "./idb";

export const GRAPH_DB = "eo_graph_memory";
const SNAP = "snapshots";

export type GraphStatus = { state: "idle" | "loading" | "ready" | "error"; error?: string; engine: string; profileId?: string; loadMs?: number };
type Listener = (s: GraphStatus) => void;

class GraphMemoryImpl {
  private mod: GrafeoModule | null = null;
  private core: GraphCore | null = null;
  private key: Uint8Array | null = null;
  private profileId: string | null = null;
  private opening: Promise<GraphCore> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  status: GraphStatus = { state: "idle", engine: `GrafeoDB lite ${GRAFEO_VERSION} (WASM)` };
  private listeners = new Set<Listener>();

  onStatus(fn: Listener): () => void { this.listeners.add(fn); fn(this.status); return () => this.listeners.delete(fn); }
  private set(s: Partial<GraphStatus>) { this.status = { ...this.status, ...s }; for (const l of this.listeners) l(this.status); }

  /** Open (and lazily load) the graph of a profile. Throws when the engine is unavailable. */
  open(profileId: string): Promise<GraphCore> {
    if (this.core && this.profileId === profileId) return Promise.resolve(this.core);
    if (this.opening && this.profileId === profileId) return this.opening;
    this.flushNow();
    this.profileId = profileId; this.core = null;
    const t0 = performance.now();
    this.set({ state: "loading", error: undefined, profileId });
    this.opening = (async () => {
      try {
        this.mod = this.mod || (await loadGrafeo());
        let key = await idbGet<Uint8Array>(GRAPH_DB, SNAP, `key:${profileId}`);
        if (!key) { key = crypto.getRandomValues(new Uint8Array(32)); await idbPut(GRAPH_DB, SNAP, `key:${profileId}`, key); }
        this.key = key;
        const snap = await idbGet<Uint8Array>(GRAPH_DB, SNAP, `graph:${profileId}`);
        let db;
        if (snap) {
          try { db = this.mod.Database.importSnapshotSigned(snap, key); }
          catch (e) { throw new Error(`Saved graph memory failed its integrity check and was not loaded (${(e as Error).message || e}). Delete the profile's memory to start again.`); }
        } else db = new this.mod.Database();
        this.core = new GraphCore(db);
        this.set({ state: "ready", loadMs: Math.round(performance.now() - t0) });
        if (typeof window !== "undefined") window.addEventListener("pagehide", () => this.flushNow(), { once: true });
        return this.core;
      } catch (e) {
        const msg = (e as Error)?.message || String(e);
        this.set({ state: "error", error: msg });
        this.opening = null; this.profileId = null;
        throw e;
      }
    })();
    return this.opening;
  }

  current(): GraphCore | null { return this.core; }

  /** Write helper: runs fn on the open graph and schedules a snapshot save. */
  async write<T>(profileId: string, fn: (g: GraphCore) => T): Promise<T> {
    const g = await this.open(profileId);
    const out = fn(g);
    this.scheduleSave();
    return out;
  }
  async read<T>(profileId: string, fn: (g: GraphCore) => T): Promise<T> { return fn(await this.open(profileId)); }

  recordPage(profileId: string, obs: PageObservation) { return this.write(profileId, (g) => g.recordPage(obs)); }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushNow(), 400);
  }
  flushNow(): Promise<void> {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    if (!this.core || !this.key || !this.profileId) return Promise.resolve();
    const bytes = this.core.db.exportSnapshotSigned(this.key);
    return idbPut(GRAPH_DB, SNAP, `graph:${this.profileId}`, bytes).catch(() => undefined);
  }

  async exportSigned(profileId: string): Promise<{ bytes: Uint8Array | null; key: Uint8Array | null }> {
    if (this.profileId === profileId) await this.flushNow();
    return { bytes: (await idbGet<Uint8Array>(GRAPH_DB, SNAP, `graph:${profileId}`)) || null, key: (await idbGet<Uint8Array>(GRAPH_DB, SNAP, `key:${profileId}`)) || null };
  }

  async importSigned(profileId: string, bytes: Uint8Array, key: Uint8Array) {
    this.mod = this.mod || (await loadGrafeo());
    this.mod.Database.importSnapshotSigned(bytes, key); // throws when the file was changed
    await idbPut(GRAPH_DB, SNAP, `key:${profileId}`, key);
    await idbPut(GRAPH_DB, SNAP, `graph:${profileId}`, bytes);
    if (this.profileId === profileId) { this.core = null; this.opening = null; this.profileId = null; }
  }

  /** Delete one profile's graph (snapshot + key) and close it if open. */
  async wipe(profileId: string) {
    if (this.profileId === profileId) {
      if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
      try { this.core?.db.free?.(); } catch { /* already freed */ }
      this.core = null; this.opening = null; this.profileId = null; this.key = null;
      this.set({ state: "idle", profileId: undefined });
    }
    await idbDelete(GRAPH_DB, SNAP, `graph:${profileId}`);
    await idbDelete(GRAPH_DB, SNAP, `key:${profileId}`);
  }

  /** Close everything without saving (used by "delete all local data"). */
  reset() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    this.core = null; this.opening = null; this.profileId = null; this.key = null;
    this.set({ state: "idle", profileId: undefined, error: undefined });
  }
}
export const graphMemory = new GraphMemoryImpl();
