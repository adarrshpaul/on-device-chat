/**
 * Browser harness entry for tests/e2e/vector_memory_browser.mjs.
 * Built with the same `@xenova/transformers` alias as the library build, so the real EntityDB runs
 * against real IndexedDB, with the inert shim in place of transformers.js.
 */
import { VectorMemory } from "../../../src/lib/vectorMemory";
// Direct handle on EntityDB, to act like a host page that also uses EntityDB in the same IndexedDB.
import { EntityDB } from "@babycommando/entity-db";

const DIM = 32;
function hashEmbed(text: string): Float32Array {
  const v = new Array(DIM).fill(0);
  for (const tok of text.toLowerCase().match(/[a-z0-9]+/g) || []) {
    let h = 2166136261;
    for (const ch of tok) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    v[h % DIM] += 1;
  }
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return Float32Array.from(v.map((x) => x / n));
}

(window as any).__vm = {
  VectorMemory,
  EntityDB,
  embedder: { isExtractorReady: true, embed: async (texts: string[]) => texts.map(hashEmbed) },
  hashEmbed,
};
