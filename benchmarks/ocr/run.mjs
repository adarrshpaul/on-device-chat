// Usage: node run.mjs tess|paddle  -> writes results-<reader>.json. Fixed scoring code, run after FROZEN.sha256 was written.
import { chromium } from "../../frontend/node_modules/playwright/index.mjs"; import fs from "node:fs"; import { startServer } from "./server.mjs";
const READER = process.argv[2]; if (!["tess", "paddle"].includes(READER)) throw new Error("reader?");
const CASES_FILE = process.argv[3] || "cases/cases.json"; const SUFFIX = process.argv[4] ? "-" + process.argv[4] : "";
const words = (s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
function recall(ans, out) { const bag = new Map(); for (const w of words(out)) bag.set(w, (bag.get(w) || 0) + 1); let hit = 0; const aw = words(ans); for (const w of aw) { if ((bag.get(w) || 0) > 0) { hit++; bag.set(w, bag.get(w) - 1); } } return { hit, total: aw.length }; }
function lev(a, b) { const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const srv = await startServer(4399); const cases = JSON.parse(fs.readFileSync(CASES_FILE, "utf8")).cases;
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: "block" }); const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push("pageerror " + e.message.slice(0, 300))); page.on("console", (m) => { if (m.type() === "error") errs.push("console " + m.text().slice(0, 300)); });
await fetch("http://127.0.0.1:4399/__reset"); await page.goto(`http://127.0.0.1:4399/?reader=${READER}`); await page.waitForFunction(() => window.benchReady);
const init = await page.evaluate(() => window.bench.init()); const b64 = (id) => fs.readFileSync(`cases/${id}.png`).toString("base64");
const warm = await page.evaluate((b) => window.bench.run(b), b64("S-prices-numbers")); // warm-up, result discarded
const first = null; const rows = []; const times = [];
await page.evaluate(() => window.bench.startFrames());
for (let pass = 0; pass < 2; pass++) for (const c of cases) { const r = await page.evaluate((b) => window.bench.run(b), b64(c.id)); times.push(r.ms); if (pass === 0) rows.push({ id: c.id, set: c.set, kind: c.kind, ms: r.ms, out: r.text, ans: c.text }); else rows.find((x) => x.id === c.id).ms2 = r.ms; }
const frames = await page.evaluate(() => window.bench.stopFrames());
const bytes = Object.fromEntries(await (await fetch("http://127.0.0.1:4399/__bytes")).json()); const storedBytes = Object.fromEntries(await (await fetch("http://127.0.0.1:4399/__stored")).json()); const totalBytes = Object.values(bytes).reduce((a, b) => a + b, 0); const totalStored = Object.values(storedBytes).reduce((a, b) => a + b, 0);
const sum = (set) => { const r = rows.filter((x) => x.set === set); let hit = 0, tot = 0, cer = []; for (const x of r) { const s = recall(x.ans, x.out); hit += s.hit; tot += s.total; x.recall = s.total ? s.hit / s.total : 0; const A = norm(x.ans), O = norm(x.out); x.cer = lev(A, O) / Math.max(1, A.length); cer.push(x.cer); } return { images: r.length, wordRecall: tot ? hit / tot : 0, words: tot, meanCER: cer.reduce((a, b) => a + b, 0) / cer.length, medianMs: med(r.flatMap((x) => [x.ms, x.ms2])) }; };
const res = { reader: READER, when: new Date().toISOString(), engine: "headless Chromium (Playwright), WASM only, no cross-origin isolation", initMs: init.initMs, warmupMs: warm.ms, sets: Object.fromEntries([...new Set(cases.map((c) => c.set))].map((k) => [k, sum(k)])), medianMsAll: med(times), frames, downloadBytes: totalBytes, downloadBytesStored: totalStored, files: bytes, filesStored: storedBytes, errors: errs.slice(0, 5), rows };
fs.writeFileSync(`results-${READER}${SUFFIX}.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ reader: READER, initMs: Math.round(res.initMs), warmupMs: Math.round(warm.ms), ...Object.fromEntries(Object.entries(res.sets).map(([k, v]) => [k, { recall: +v.wordRecall.toFixed(3), cer: +v.meanCER.toFixed(3), medianMs: Math.round(v.medianMs) }])), frames, downloadMB: +(totalBytes / 1e6).toFixed(2), storedMB: +(totalStored / 1e6).toFixed(2), errors: errs.slice(0, 3) }));
await browser.close(); srv.close();
