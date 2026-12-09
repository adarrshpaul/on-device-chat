/**
 * Semantic memory, phase A: find a known page by meaning when graph word matching finds nothing.
 *
 * - Model: MiniLM (Xenova/all-MiniLM-L6-v2, 23 MB), the widget's existing embedder. Opt-in: it runs only with the
 *   user's "minilm-memory" consent (Profile panel switch; separate from the chat tier's "minilm"). Without consent this module does nothing.
 * - Page text = title + h1 + link labels that point to the page (the same fields graph word matching reads).
 * - Vectors are a cache of that text, per profile, in IndexedDB SEMANTIC_DB (float, quantizer "none").
 *   Profile delete and "Turn off" delete them. "Export all data" includes them (with the page text they came from).
 * - Acceptance rule chosen on a dev set and checked once on a held-out set (benchmarks/semantic_memory/GATE.md):
 *   cosine >= 0.30 and lead over the second page >= 0.10. Held-out: graph alone 0/30, graph + meaning 12/30,
 *   3 wrong pages (near misses), 0 pages chosen for 8 questions with no right page.
 */
import { CompactEngine } from "../compactEngine";
import { hasModelConsent } from "../permissions";
import { idbAll, idbDelete, idbPut } from "./idb";
import { looksSensitive } from "./sensitive";

export const SEMANTIC_DB = "eo_semantic_memory";
const STORE = "vectors";
export const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
export const RECALL_MIN_COS = 0.3;
export const RECALL_MIN_LEAD = 0.1;

export interface PageDoc { key: string; title: string; h1?: string; labels: string[] }
interface VecRow { profileId: string; key: string; text: string; vec: number[]; model: string; dims: number; quantizer: "none"; ts: number }
export interface Recall { key: string; title: string; cos: number; lead: number }

let engine: CompactEngine | null = null;
export function semanticOn(): boolean { return hasModelConsent("minilm-memory"); }

async function embedder(): Promise<CompactEngine | null> {
  if (!semanticOn()) return null;
  if (!engine) engine = new CompactEngine();
  await engine.initEmbedder();
  return engine;
}

export function docText(p: PageDoc): string {
  return [p.title, p.h1 || "", ...new Set(p.labels)].filter(Boolean).join(". ").slice(0, 600);
}
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Vectors for these pages: read from the cache, embed only new or changed text, write back. */
async function pageVectors(profileId: string, pages: PageDoc[], eng: CompactEngine): Promise<Map<string, number[]>> {
  const cached = new Map<string, VecRow>();
  for (const r of await idbAll<VecRow>(SEMANTIC_DB, STORE)) if (r.value?.profileId === profileId && r.value.model === MODEL_ID) cached.set(r.value.key, r.value);
  const out = new Map<string, number[]>(); const todo: PageDoc[] = [];
  for (const p of pages) { const c = cached.get(p.key); if (c && c.text === docText(p)) out.set(p.key, c.vec); else todo.push(p); }
  const safe = todo.filter((p) => !looksSensitive(docText(p)));
  if (safe.length) {
    const vs = await eng.embed(safe.map(docText));
    for (let i = 0; i < safe.length; i++) {
      const vec = Array.from(vs[i]);
      out.set(safe[i].key, vec);
      await idbPut(SEMANTIC_DB, STORE, `${profileId}|${safe[i].key}`, { profileId, key: safe[i].key, text: docText(safe[i]), vec, model: MODEL_ID, dims: vec.length, quantizer: "none", ts: Date.now() } satisfies VecRow);
    }
  }
  return out;
}

/** Best page by meaning, or null when off, unsure (rule above), or nothing to compare. Never throws. */
export async function recallPage(profileId: string, query: string, pages: PageDoc[], excludeKey?: string): Promise<Recall | null> {
  try {
    const cands = pages.filter((p) => p.key !== excludeKey);
    if (cands.length < 2 || !query.trim() || looksSensitive(query)) return null;
    const eng = await embedder(); if (!eng) return null;
    const vecs = await pageVectors(profileId, cands, eng);
    const [q] = await eng.embed([query]);
    const ranked = cands.filter((p) => vecs.has(p.key)).map((p) => ({ p, c: dot(q, vecs.get(p.key)!) })).sort((a, b) => b.c - a.c);
    if (ranked.length < 2) return null;
    const lead = ranked[0].c - ranked[1].c;
    if (ranked[0].c < RECALL_MIN_COS || lead < RECALL_MIN_LEAD) return null;
    return { key: ranked[0].p.key, title: ranked[0].p.title, cos: ranked[0].c, lead };
  } catch { return null; }
}

/** Remove one profile's vectors (profile delete). */
/** True when the vector database exists. Checked first so that reading a count does not create an empty database. */
async function storeExists(): Promise<boolean> {
  try { return typeof indexedDB.databases !== "function" || (await indexedDB.databases()).some((d) => d.name === SEMANTIC_DB); } catch { return false; }
}
export async function wipeSemantic(profileId: string): Promise<void> {
  if (!(await storeExists())) return;
  try { for (const r of await idbAll<VecRow>(SEMANTIC_DB, STORE)) if (r.value?.profileId === profileId) await idbDelete(SEMANTIC_DB, STORE, r.key); } catch { /* no store yet */ }
}
export async function semanticCount(profileId: string): Promise<number> {
  if (!(await storeExists())) return 0;
  try { return (await idbAll<VecRow>(SEMANTIC_DB, STORE)).filter((r) => r.value?.profileId === profileId).length; } catch { return 0; }
}
