// Usage: from this folder, with a node_modules link to the widget packages (@grafeo-db/wasm-lite, @huggingface/transformers)
// and the MiniLM model already cached (this script never downloads). Question and success rule: PREREG.md.
import { Database } from "@grafeo-db/wasm-lite"; import { pipeline, env } from "@huggingface/transformers"; import fs from "node:fs";
import { GraphCore } from "../../../frontend/src/lib/memory/graphCore.ts";
env.allowRemoteModels = false; // cached model only: this script must never download
const DIR = new URL("../", import.meta.url).pathname;
const ext = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
const emb = async (ts) => { const o = await ext(ts, { pooling: "mean", normalize: true }); const d = o.dims.at(-1); return ts.map((_, i) => o.data.slice(i * d, (i + 1) * d)); };
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const docOf = (p) => [p.title, p.h1, ...p.labels].join(". ");
const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || [];
function bm25(docs, q, k1 = 1.5, b = 0.75) {
  const toks = docs.map(words); const N = docs.length, avg = toks.reduce((s, t) => s + t.length, 0) / N;
  const df = new Map(); for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) || 0) + 1);
  return toks.map((t) => { const tf = new Map(); for (const w of t) tf.set(w, (tf.get(w) || 0) + 1); let s = 0;
    for (const w of new Set(words(q))) { const f = tf.get(w) || 0; if (!f) continue; const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5)); s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * t.length / avg)); } return s; });
}
const K = 60;
const rrf = (lists) => { const sc = new Map(); for (const l of lists) l.forEach((key, i) => sc.set(key, (sc.get(key) || 0) + 1 / (K + i + 1))); return [...sc.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k); };
async function run(file) {
  const D = JSON.parse(fs.readFileSync(DIR + file, "utf8")); const graphs = {}, vecs = {};
  for (const [site, pages] of Object.entries(D.sites)) {
    const g = new GraphCore(new Database()); const home = pages[0].key;
    for (const p of pages) g.recordPage({ key: p.key, title: p.title, h1: p.h1, links: [] });
    g.recordPage({ key: home, title: pages[0].title, h1: pages[0].h1, links: pages.map((p) => ({ label: p.labels[0], key: p.key })) });
    graphs[site] = g; vecs[site] = await emb(pages.map(docOf));
  }
  const m = { graph: [0, 0], bm25: [0, 0], minilm: [0, 0], fusion: [0, 0], fusionNoGraph: [0, 0] }; let n = 0; const miss = [];
  for (const q of D.queries.filter((x) => x.want)) {
    n++; const pages = D.sites[q.site]; const keys = pages.map((p) => p.key);
    const gl = (graphs[q.site].findPages(q.q) || []).filter((r) => r.score > 0).map((r) => r.key);
    const bs = bm25(pages.map(docOf), q.q); const bl = keys.map((k, i) => [k, bs[i]]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const [qv] = await emb([q.q]); const ml = vecs[q.site].map((v, i) => [keys[i], cos(qv, v)]).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const lists = { graph: gl, bm25: bl, minilm: ml, fusion: rrf([gl, bl, ml]), fusionNoGraph: rrf([bl, ml]) };
    for (const [name, l] of Object.entries(lists)) { if (l[0] === q.want) m[name][0]++; if (l.slice(0, 3).includes(q.want)) m[name][1]++; }
    if (lists.fusion[0] !== q.want) miss.push(`${q.q} -> ${lists.fusion[0]} (want ${q.want}); minilm top ${ml[0]}`);
  }
  return { file, answerable: n, top1_top3: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, `${v[0]}/${n} , ${v[1]}/${n}`])), fusionMisses: miss };
}
const out = []; for (const f of ["pages_queries.json", "pages_queries_holdout.json"]) { const r = await run(f); out.push(r); console.log(JSON.stringify({ ...r, fusionMisses: r.fusionMisses.length }, null, 1)); }
fs.writeFileSync("rrf_results.json", JSON.stringify(out, null, 2));
