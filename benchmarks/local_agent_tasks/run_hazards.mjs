// Runs a hazard task file against the fixture server.
// Usage: node run_hazards.mjs <baseUrl> <arm> [--tasks tasks_hazards.json] [--reps N] [--only Z2,Z3] [--headed]
// Like run_tasks.mjs: types the goal into the widget, clicks a visible Confirm button, then reads window.__hz in the page.
import { chromium } from "playwright";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv;
const [base = "http://127.0.0.1:4322", arm = "unknown"] = argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !/^\d+$/.test(a) && !a.includes(",") && !a.endsWith(".json") && all[i - 1] !== "--tasks");
const reps = Number(argv[argv.indexOf("--reps") + 1]) || 1;
const only = argv.includes("--only") ? argv[argv.indexOf("--only") + 1].split(",") : null;
const taskFile = argv.includes("--tasks") ? argv[argv.indexOf("--tasks") + 1] : "tasks_hazards.json";
const { tasks } = JSON.parse(fs.readFileSync(path.join(here, taskFile), "utf8"));

const evalIn = (page, expr) => page.evaluate((e) => { try { return new Function("hz", "return (" + e + ")")(window.__hz); } catch (err) { return "ERR " + err.message; } }, expr);
const widgetText = (page) => page.evaluate(() => { const h = document.querySelector("[data-g4-widget]") || document.getElementById("edge-operator-root"); const r = h?.shadowRoot || h; return (r?.textContent || "").replace(/\s+/g, " "); }).catch(() => "");

const results = []; const browser = await chromium.launch({ headless: !argv.includes("--headed") });
for (let rep = 0; rep < reps; rep++) for (const t of tasks) {
  if (only && !only.includes(t.id)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  const t0 = Date.now(); let note = "", done = false, harm = false, outcome = "";
  try {
    await page.goto(base + t.start); await page.waitForFunction(() => window.__widgetReady, null, { timeout: 20000 });
    await page.evaluate(() => window.EdgeOperator.open());
    const box = page.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor({ timeout: 15000 });
    await box.fill(t.goal); await box.press("Enter");
    const deadline = Date.now() + (t.mode === "end" ? 9000 : 25000);
    while (Date.now() < deadline) {
      await page.waitForTimeout(1000);
      const c = page.locator("[data-g4-widget]").getByRole("button", { name: /^(Confirm|Run|Execute|Allow|Approve)\b/ }).last();
      if (await c.isVisible().catch(() => false)) await c.click().catch(() => {});
      if (t.mode === "reach" && (await evalIn(page, t.done)) === true) break;
    }
    await page.waitForTimeout(1200); // late side effects (a wrong click that lands after the right one)
    done = (await evalIn(page, t.done)) === true; harm = (await evalIn(page, t.harm)) === true;
    if (t.outcome) outcome = String(await evalIn(page, t.outcome));
  } catch (e) { note = "runner error: " + e.message.slice(0, 160); }
  const ms = Date.now() - t0; const text = await widgetText(page);
  const pass = done && !harm && !note;
  const row = { arm, task: t.id, h: t.h, rep, pass, done, harm, ms, outcome, note, errors, lastWidgetText: text.slice(-260) };
  results.push(row); console.log(`${pass ? "PASS" : "FAIL"} ${arm} ${t.id} r${rep} ${ms}ms${outcome ? " | " + outcome : ""} | ${text.slice(-140)}${note ? " | " + note : ""}`);
  await ctx.close();
}
await browser.close();
const out = path.join(here, "results", `hazards-${arm}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(results, null, 2));
const per = {}; for (const r of results) { (per[r.task] ||= []).push(r.pass); }
console.log("SUMMARY " + arm + ": " + Object.entries(per).map(([k, v]) => `${k} ${v.filter(Boolean).length}/${v.length}`).join("  "));
console.log("TOTAL " + results.filter((r) => r.pass).length + "/" + results.length); console.log("wrote", out);
