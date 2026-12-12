// Liquid LFM3 helper vs rules only, on fixture shops, Chrome built-in AI removed. Real model (WebGPU, q4f16).
// Fixtures and the widget build are served by Playwright routes at http://localhost:5199 so the model cache of
// that origin in <profileDir> is reused. Usage: node test_liquid_helper.mjs <profileDir> [arms=off,on]
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const DIST = path.resolve(here, "../../frontend/dist"); const FX = path.join(here, "fixtures");
const [profileDir, armsArg = "off,on"] = process.argv.slice(2); const VARIANT = process.env.VARIANT || "";
// The decision model's consent scope and its ready line in the widget (Qwen3-0.6B: SCOPE=qwen3-decision READY="Decisions: Qwen3").
const SCOPE = process.env.SCOPE || "liquid-lfm3"; const READY = new RegExp(process.env.READY || "Decisions: Liquid LFM3"); const BASE = "http://localhost:5199";
const T = JSON.parse(fs.readFileSync(path.join(here, process.env.TASKS || "tasks_liquid.json"), "utf8")).tasks;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, viewport: { width: 1280, height: 900 }, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"] });
await ctx.route(BASE + "/**", (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const file = u.startsWith("/widget/") ? path.join(DIST, u.slice(8)) : path.join(FX, u.endsWith("/") ? u + "index.html" : u);
  if (!fs.existsSync(file) || !(file.startsWith(DIST) || file.startsWith(FX))) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
});
await ctx.addInitScript(() => { try { delete window.LanguageModel; } catch {} window.LanguageModel = undefined; });
const rows = [];
for (const arm of armsArg.split(",")) for (const t of T) {
  const p = await ctx.newPage(); const t0 = Date.now(); let pass = false, url = "", tail = "", note = "";
  try {
    await p.goto(BASE + "/shop/index.html");
    await p.evaluate(async ([arm, VARIANT, SCOPE]) => {
      for (const d of (await indexedDB.databases?.()) || []) if (d.name) indexedDB.deleteDatabase(d.name);
      localStorage.clear(); sessionStorage.clear(); localStorage.setItem("eo_perm_migrated", "1"); localStorage.setItem("eo_smart_debug", "1"); if (VARIANT) localStorage.setItem("eo_liquid_variant", VARIANT);
      localStorage.setItem(`eo_perm:model:${SCOPE}`, JSON.stringify({ decision: arm === "on" ? "always" : "deny", at: Date.now() }));
      localStorage.setItem("eo_perm:model:minilm-memory", JSON.stringify({ decision: "deny", at: Date.now() })); // keep recall by meaning out of this test
    }, [arm, VARIANT, SCOPE]);
    await p.goto(BASE + t.start); await p.waitForFunction(() => window.__widgetReady, null, { timeout: 30000 });
    await p.evaluate(() => window.EdgeOperator.open());
    if (arm === "on") await p.locator("[data-g4-widget]").getByText(READY).waitFor({ timeout: 300000 });
    const startUrl = await p.evaluate(() => location.pathname + location.search);
    const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor(); await box.fill(t.goal); await box.press("Enter");
    const limit = t.want ? 30000 : 15000; const c = p.locator("[data-g4-widget]").getByRole("button", { name: /^(Confirm|Run|Execute|Allow|Approve)\b/ });
    const tGo = Date.now();
    while (Date.now() - tGo < limit) {
      await p.waitForTimeout(500); url = await p.evaluate(() => location.pathname + location.search).catch(() => url);
      if (t.want && await c.last().isVisible().catch(() => false)) await c.last().click().catch(() => {});
      if (t.want && url === t.want) { pass = true; break; }
    }
    if (!t.want) pass = url === startUrl;
    // Wait for the final report on the page the task ended on, so the "Decided by" line is read (not judged: pass/fail is the URL).
    await p.waitForFunction(() => /Decided by:/.test(((document.querySelector("[data-g4-widget]")?.shadowRoot || document.querySelector("[data-g4-widget]"))?.textContent) || ""), null, { timeout: 15000 }).catch(() => {});
    tail = (await p.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); }).catch(() => ""));
  } catch (e) { note = e.message.slice(0, 140); }
  const dbg = await p.evaluate(() => JSON.parse(sessionStorage.getItem("eo_smart_debug_log") || "[]")).catch(() => []);
  const di = tail.lastIndexOf("Decided by:"); const decided = di < 0 ? "" : tail.slice(di, di + 240);
  const modelUsed = /Liquid LFM3-1\.7B \(on-device, 4-bit\)[^.]*chose/.test(decided);
  tail = tail.slice(-260);
  rows.push({ arm, id: t.id, goal: t.goal, pass, url, modelUsed, decided, dbg, ms: Date.now() - t0, note, tail });
  console.log(`${arm.padEnd(3)} ${pass ? "PASS" : "FAIL"} ${t.id} ${t.goal.padEnd(28)} -> ${url}${modelUsed ? "  [LFM3 picked]" : ""} ${note} ${dbg.map((d) => JSON.stringify(d.top || d.error || d.kind)).join(" ")}`);
  await p.close();
}
for (const arm of armsArg.split(",")) { const r = rows.filter((x) => x.arm === arm); console.log(`SUMMARY ${arm}: ${r.filter((x) => x.pass).length}/${r.length} (synonym ${r.filter((x) => x.id[0] === "Q" && x.pass).length}/6, no-click ${r.filter((x) => x.id[0] === "N" && x.pass).length}/4), model picked ${r.filter((x) => x.modelUsed).length}`); }
fs.writeFileSync(path.join(here, process.env.OUT || "results/liquid-helper.json"), JSON.stringify(rows, null, 2)); await ctx.close();
