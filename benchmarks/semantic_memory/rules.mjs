// Scores acceptance rules (cos >= T and top1 - top2 >= M) for fused recall. Usage: node rules.mjs <file> [T M]
// Without T M: sweeps rules (use on the dev file only). With T M: applies one rule (use once on the held-out file).
import { Database } from "@grafeo-db/wasm-lite"; import { pipeline } from "@huggingface/transformers"; import fs from "node:fs";
import { GraphCore } from "../../frontend/src/lib/memory/graphCore.ts";
const [file, Targ, Marg] = process.argv.slice(2); const D = JSON.parse(fs.readFileSync(file, "utf8"));
const ext = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
const emb = async (ts) => { const o = await ext(ts, { pooling: "mean", normalize: true }); const d = o.dims.at(-1); return ts.map((_, i) => o.data.slice(i * d, (i + 1) * d)); };
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const docOf = (p) => [p.title, p.h1, ...p.labels].join(". "); const G = {}, V = {};
for (const [site, pages] of Object.entries(D.sites)) { const g = new GraphCore(new Database());
  for (const p of pages) g.recordPage({ key: p.key, title: p.title, h1: p.h1, links: [] });
  g.recordPage({ key: pages[0].key, title: pages[0].title, h1: pages[0].h1, links: pages.map((p) => ({ label: p.labels[0], key: p.key })) }); G[site] = g; V[site] = await emb(pages.map(docOf)); }
const R = [];
for (const q of D.queries) { const pages = D.sites[q.site]; const gm = G[q.site].findPages(q.q)[0]; const [qv] = await emb([q.q]);
  const sc = V[q.site].map((v, i) => ({ key: pages[i].key, c: cos(qv, v) })).sort((a, b) => b.c - a.c);
  R.push({ ...q, graph: gm && gm.score >= 0.75 ? gm.key : null, top: sc[0].key, c: sc[0].c, m: sc[0].c - sc[1].c }); }
const evalRule = (T, M) => { let right = 0, wrong = 0; for (const r of R) { const pick = r.graph ?? (r.c >= T && r.m >= M ? r.top : null);
  if (r.want && pick === r.want) right++; else if (pick) wrong++; } return { T, M, right, wrong }; };
const graphOnly = R.filter((r) => r.want && r.graph === r.want).length;
const ans = R.filter((r) => r.want).length;
if (Targ) { const e = evalRule(+Targ, +Marg); console.log(JSON.stringify({ file, answerable: ans, noAnswer: R.length - ans, graphOnlyRight: graphOnly, fused: e, gain: e.right - graphOnly }));
  fs.writeFileSync(`results/apply-${file.replace(".json", "")}-T${Targ}-M${Marg}.json`, JSON.stringify({ graphOnly, e, R }, null, 2)); }
else { console.log("graph only right:", graphOnly, "of", ans); for (const T of [0.25, 0.3, 0.35, 0.4, 0.45, 0.5]) for (const M of [0, 0.03, 0.05, 0.08, 0.1]) { const e = evalRule(T, M); console.log(`T=${T} M=${M} right=${e.right} wrong=${e.wrong}`); } }
