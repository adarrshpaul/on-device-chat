// Runs the frozen decision set (cases.json + pages.json) through the widget's own LiquidDecisionModel.choose()
// in Chromium with WebGPU (q4f16, the shipping path), using the routeBrowserStep prompt format.
// Usage: node run_eval.mjs <modelId> <profileDir> <out.json> [devBase=http://localhost:5199]
import { chromium } from "playwright"; import fs from "node:fs";
const [modelId, profileDir, outFile, base = "http://localhost:5199"] = process.argv.slice(2);
const pages = JSON.parse(fs.readFileSync("pages.json", "utf8")); const cases = JSON.parse(fs.readFileSync("cases.json", "utf8"));
const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"] });
const page = ctx.pages()[0] || (await ctx.newPage()); page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 160)));
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 160)); });
await page.goto(base + "/", { waitUntil: "load" });
await page.evaluate(() => localStorage.setItem("eo_perm:model:liquid-lfm3", JSON.stringify({ decision: "always", at: Date.now() })));
const t0 = Date.now(); let last = -1;
const prog = setInterval(async () => { const p = await page.evaluate(() => window.__lm?.getState?.()).catch(() => null); if (p && Math.round(p.progress * 20) !== last) { last = Math.round(p.progress * 20); console.log(`${Math.round((Date.now() - t0) / 1000)}s ${p.status} ${Math.round(p.progress * 100)}% ${p.device || ""}`); } }, 5000);
const load = await page.evaluate(async (id) => {
  const m = await import("/src/lib/liquidDecisionModel.ts"); window.__lm = new m.LiquidDecisionModel(id);
  const gpu = await navigator.gpu?.requestAdapter?.(); const info = gpu ? (gpu.info || {}) : null;
  try { await window.__lm.load(); return { ok: true, gpu: info && { vendor: info.vendor, architecture: info.architecture } }; } catch (e) { return { ok: false, error: String(e?.message || e) }; }
}, modelId);
clearInterval(prog); const loadS = Math.round((Date.now() - t0) / 1000); console.log("load:", JSON.stringify(load), `${loadS}s`);
if (!load.ok) { fs.writeFileSync(outFile, JSON.stringify({ modelId, load, loadS }, null, 2)); await ctx.close(); process.exit(1); }
const OPS = { CLICK: "Click, open, navigate, visit, view, or tap a button, link, tab, or interactive control", TYPE_TEXT: "Type, enter, fill, or search text into an input or form field", SELECT: "Select an option from a dropdown or checkbox", DONE: "The goal is already fully accomplished or the target state is reached" };
const rows = [];
// One warm-up call (not scored) so the first case does not carry shader compilation time.
await page.evaluate(() => window.__lm.choose("Goal: \"x\"", "Pick one.", ["a", "b"]));
for (const c of cases) {
  const cands = pages[c.page].candidates;
  const opts = cands.map((x) => `<${x.role}> "${x.text.slice(0, 80)}" [${x.selector}]`).concat(["None of the above elements match the desired action"]);
  const want = c.target === "none" ? cands.length : cands.findIndex((x) => x.selector === c.target || (c.target === "utils.js" && x.text === "utils.js"));
  const state = `Goal: "${c.goal}"\nHistory: start`;
  const r = await page.evaluate(async ({ state, opts, ops }) => {
    const t = performance.now(); const tp = await window.__lm.choose(state, "Which shortlisted element should be targeted?", opts); const tMs = performance.now() - t;
    const o = performance.now(); const op = await window.__lm.choose(state, "What is the next browser operation to accomplish the goal?", Object.values(ops)); const oMs = performance.now() - o;
    return { tp, tMs, op, oMs };
  }, { state, opts, ops: OPS });
  const pick = r.tp.indexOf(Math.max(...r.tp)); const opPick = Object.keys(OPS)[r.op.indexOf(Math.max(...r.op))];
  const sorted = [...r.tp].sort((a, b) => b - a);
  const row = { id: c.id, goal: c.goal, want, pick, ok: pick === want, conf: +sorted[0].toFixed(3), margin: +(sorted[0] - sorted[1]).toFixed(3), wantOp: c.op, opPick, opOk: c.op ? opPick === c.op : null, targetMs: Math.round(r.tMs), opMs: Math.round(r.oMs), picked: opts[pick].slice(0, 70) };
  rows.push(row); console.log(`${row.ok ? "PASS" : "FAIL"} ${c.id} conf=${row.conf} op=${opPick}${row.opOk === false ? "(x)" : ""} ${row.targetMs}ms  -> ${row.picked}`);
}
const n = rows.length, ok = rows.filter((r) => r.ok).length, opN = rows.filter((r) => r.opOk !== null), opOk = opN.filter((r) => r.opOk).length;
const ms = rows.map((r) => r.targetMs).sort((a, b) => a - b);
const summary = { modelId, gpu: load.gpu, loadS, target: `${ok}/${n}`, operation: `${opOk}/${opN.length}`, targetMsP50: ms[Math.floor(n / 2)], targetMsMax: ms[n - 1], when: new Date().toISOString() };
console.log("SUMMARY", JSON.stringify(summary)); fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2)); await ctx.close();
