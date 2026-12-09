// Gate A: graph memory word matching (real GraphCore.findPages on GrafeoDB lite) vs MiniLM meaning (the widget's
// model, Xenova/all-MiniLM-L6-v2, mean pooling, normalised) vs fused. Usage: node eval_pages.mjs
import { Database } from "@grafeo-db/wasm-lite"; import { pipeline } from "@huggingface/transformers"; import fs from "node:fs";
import { GraphCore } from "../../frontend/src/lib/memory/graphCore.ts";
const D = JSON.parse(fs.readFileSync("pages_queries.json", "utf8")); const GRAPH_T = 0.75, SEM_T = 0.5;
const ext = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
const emb = async (ts) => { const o = await ext(ts, { pooling: "mean", normalize: true }); const d = o.dims.at(-1); return ts.map((_, i) => o.data.slice(i * d, (i + 1) * d)); };
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const docOf = (p) => [p.title, p.h1, ...p.labels].join(". ");
const graphs = {}, vecs = {};
for (const [site, pages] of Object.entries(D.sites)) {
  const g = new GraphCore(new Database()); const home = pages[0].key;
  for (const p of pages) g.recordPage({ key: p.key, title: p.title, h1: p.h1, links: [] });
  g.recordPage({ key: home, title: pages[0].title, h1: pages[0].h1, links: pages.map((p) => ({ label: p.labels[0], key: p.key })) });
  graphs[site] = g; vecs[site] = await emb(pages.map(docOf));
}
const rows = []; const t0 = Date.now();
for (const q of D.queries) {
  const pages = D.sites[q.site]; const gm = graphs[q.site].findPages(q.q)[0];
  const graph = gm && gm.score >= GRAPH_T ? gm.key : null;
  const [qv] = await emb([q.q]); const sc = vecs[q.site].map((v, i) => ({ key: pages[i].key, c: cos(qv, v) })).sort((a, b) => b.c - a.c);
  const sem = sc[0].c >= SEM_T ? sc[0].key : null; const fused = graph ?? sem;
  rows.push({ ...q, graph, graphScore: gm?.score ?? 0, sem, semCos: +sc[0].c.toFixed(3), semTop: sc[0].key, fused });
}
const ms = (Date.now() - t0) / D.queries.length;
const score = (m) => { const ans = rows.filter((r) => r.want), none = rows.filter((r) => !r.want);
  return { right: ans.filter((r) => r[m] === r.want).length, wrongOnAnswerable: ans.filter((r) => r[m] && r[m] !== r.want).length, pickedOnNoAnswer: none.filter((r) => r[m]).length }; };
const S = { graph: score("graph"), semantic: score("sem"), fused: score("fused") };
const wrong = S.fused.wrongOnAnswerable + S.fused.pickedOnNoAnswer;
const gate = { more: S.fused.right - S.graph.right, needMore: 8, wrongPages: wrong, maxWrong: 5, pass: S.fused.right - S.graph.right >= 8 && wrong <= 5 };
for (const r of rows) console.log(`${(r.want ?? "(none)").padEnd(34)} q="${r.q}" graph=${r.graph ?? "-"} sem=${r.sem ?? "-"}(${r.semCos} ${r.semTop})`);
console.log(JSON.stringify(S)); console.log("GATE A", JSON.stringify(gate), `query embed+score ~${ms.toFixed(1)} ms (Node CPU)`);
fs.mkdirSync("results", { recursive: true }); fs.writeFileSync("results/gate-a.json", JSON.stringify({ S, gate, rows, msPerQuery: ms, when: new Date().toISOString() }, null, 2));
