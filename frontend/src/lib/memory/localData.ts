/**
 * Registry of EVERY place the widget stores data in this browser, so export and delete reach all of them.
 * If you add a store anywhere in src/, add it here; tests/test_local_data_registry.mjs greps src/ for
 * indexedDB.open / localStorage keys and fails when one is missing from this list.
 */
import { graphMemory, GRAPH_DB } from "./graphMemory";
import { profileStore, PROFILE_DB, type Profile } from "./profileStore";
import { deleteDatabase, idbAll } from "./idb";
import { SEMANTIC_DB, wipeSemantic } from "./semanticRecall";

/** IndexedDB databases with personal data (chats, routines, workflows, voice words, evals, profiles, graph). */
export const PERSONAL_IDB = [
  "gemma4_chat_sessions", "gemma4_agent_recipes", "gemma4_web_workflows", "gemma4_agent_evals",
  "eo_voice_dictionary_db", PROFILE_DB, GRAPH_DB, SEMANTIC_DB,
] as const;
/** localStorage / sessionStorage key prefixes owned by the widget (host-page keys are never touched). */
export const OWNED_PREFIXES = ["eo_", "g4_"] as const;
/** Model weights (not personal). Deleted only when the user also asks to remove downloaded models. */
export const MODEL_CACHES = ["gemma4-agent-models-v1", "transformers-cache", "webllm/model", "webllm/config", "webllm/wasm", "eo-tts-kitten", "eo-tts-voices"] as const;

function ownedKeys(s: Storage | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && OWNED_PREFIXES.some((p) => k.startsWith(p))) out.push(k); }
  return out;
}

const b64 = (u: Uint8Array) => { let s = ""; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface ProfileExport {
  format: "edge-operator-profile"; version: 1; exportedAt: string; origin: string;
  profile: Profile; graph: { engine: string; signedSnapshotB64: string | null; keyB64: string | null };
}

/** One profile: preferences + its graph memory (site map + routines). */
export async function exportProfile(id: string): Promise<ProfileExport> {
  const profile = (await profileStore.list()).find((p) => p.id === id);
  if (!profile) throw new Error("Profile not found");
  const { bytes, key } = await graphMemory.exportSigned(id);
  return { format: "edge-operator-profile", version: 1, exportedAt: new Date().toISOString(), origin: location.origin, profile,
    graph: { engine: graphMemory.status.engine, signedSnapshotB64: bytes ? b64(bytes) : null, keyB64: key ? b64(key) : null } };
}

export async function importProfile(data: ProfileExport): Promise<Profile> {
  if (data?.format !== "edge-operator-profile" || data.version !== 1) throw new Error("Not an EdgeOperator profile file");
  const p = await profileStore.create(`${data.profile.name} (imported)`, data.profile.prefs);
  if (data.graph?.signedSnapshotB64 && data.graph.keyB64) await graphMemory.importSigned(p.id, unb64(data.graph.signedSnapshotB64), unb64(data.graph.keyB64));
  return p;
}

/** Delete one profile and its graph memory. Chats/workflows are shared by all profiles and are kept. */
export async function deleteProfile(id: string): Promise<void> {
  await graphMemory.wipe(id);
  await wipeSemantic(id);
  await profileStore.remove(id);
}

/** Everything the widget stored on this site: all profiles, graphs, chats, routines, workflows, voice words, permissions. */
export async function exportAllLocalData(): Promise<Record<string, unknown>> {
  const idb: Record<string, unknown> = {};
  for (const name of PERSONAL_IDB) {
    try { idb[name] = await dumpDatabase(name); } catch (e) { idb[name] = { error: String((e as Error).message || e) }; }
  }
  const ls: Record<string, string | null> = {}; for (const k of ownedKeys(globalThis.localStorage)) ls[k] = localStorage.getItem(k);
  return { format: "edge-operator-local-data", version: 1, exportedAt: new Date().toISOString(), origin: location.origin, indexedDB: idb, localStorage: ls };
}

async function dumpDatabase(name: string): Promise<Record<string, unknown>> {
  const exists = typeof indexedDB.databases === "function" ? (await indexedDB.databases()).some((d) => d.name === name) : true;
  if (!exists) return {};
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const stores = Array.from(db.objectStoreNames); db.close();
  const out: Record<string, unknown> = {};
  for (const s of stores) {
    const rows = await idbAll<unknown>(name, s).catch(() => []);
    out[s] = rows.map((r) => ({ key: r.key, value: r.value instanceof Uint8Array ? { bytesB64: b64(r.value) } : r.value }));
  }
  return out;
}

export interface WipeReport { idbDeleted: string[]; idbNotDeleted: string[]; localKeys: number; sessionKeys: number; caches: string[] }

/** Delete all widget data on this site. Host-page data is not touched. */
export async function deleteAllLocalData(opts: { includeModels?: boolean } = {}): Promise<WipeReport> {
  graphMemory.reset(); profileStore.resetCache();
  const idbDeleted: string[] = []; const idbNotDeleted: string[] = [];
  for (const name of PERSONAL_IDB) { if ((await deleteDatabase(name)) === "deleted") idbDeleted.push(name); else idbNotDeleted.push(name); }
  const lk = ownedKeys(globalThis.localStorage); lk.forEach((k) => localStorage.removeItem(k));
  const sk = ownedKeys(globalThis.sessionStorage); sk.forEach((k) => sessionStorage.removeItem(k));
  const caches: string[] = [];
  if (opts.includeModels && typeof globalThis.caches !== "undefined") {
    for (const c of MODEL_CACHES) if (await globalThis.caches.delete(c)) caches.push(c);
  }
  return { idbDeleted, idbNotDeleted, localKeys: lk.length, sessionKeys: sk.length, caches };
}
