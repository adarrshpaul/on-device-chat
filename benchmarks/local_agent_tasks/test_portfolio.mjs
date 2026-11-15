// Portfolio check (local build of ~/code/web-apps/portfolio-showcase dist/browser, repo NOT modified).
// Arm "after" swaps assets/on-device-chat/0.5.0/* for the new widget build with a Playwright route; "baseline" keeps
// the vendored widget (sha256 cbc3eca77b9b). Usage: node test_portfolio.mjs <portfolioBase> <arm> <newDistDir>
import { chromium, devices } from "playwright"; import fs from "node:fs"; import path from "node:path";
const [base = "http://127.0.0.1:4330", arm = "after", dist = "../../frontend/dist"] = process.argv.slice(2);
const types = { ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const tasks = [
  { id: "P2", goal: "go to work", check: () => { const e = document.getElementById("work"); const r = e?.getBoundingClientRect(); return !!r && r.top < innerHeight * 0.6 && r.bottom > 0 && scrollY > 50; } },
  { id: "P3", goal: "open gemma explorer", check: () => location.pathname.startsWith("/gemma-explorer") },
  { id: "P4", goal: "open the openplc showcase", check: () => location.pathname.startsWith("/showcase/openplc") || location.pathname.startsWith("/tools/openplc") },
];
const browser = await chromium.launch(); const rows = [];
for (const [vpName, opts] of [["desktop", { viewport: { width: 1280, height: 860 } }], ["mobile", { ...devices["iPhone 13"] }]]) {
  for (const t of [{ id: "P1" }, ...tasks, { id: "P5", goal: "graph memory engine loads from the portfolio asset path" }]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage(); const errs = [];
    page.on("pageerror", (e) => errs.push(e.message.slice(0, 140)));
    if (arm === "after") await page.route("**/assets/on-device-chat/0.5.0/**", async (r) => {
      const rel = new URL(r.request().url()).pathname.split("/assets/on-device-chat/0.5.0/")[1];
      const f = path.resolve(dist, rel); if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
      return r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": types[path.extname(f)] || "application/octet-stream" } });
    });
    let pass = false, note = "";
    try {
      await page.goto(base + "/", { waitUntil: "load" });
      const tryBtn = page.getByRole("button", { name: "Try it here" }).or(page.getByRole("link", { name: "Try it here" })).first();
      await tryBtn.scrollIntoViewIfNeeded(); await tryBtn.click();
      const box = page.getByPlaceholder(/^Ask about anything/).first();
      const opened = await box.waitFor({ timeout: 20000 }).then(() => true, () => false);
      const api = await page.evaluate(() => typeof window.loadOnDeviceChat === "function" && typeof window.EdgeOperator?.open === "function");
      if (t.id === "P1") { pass = opened && api; note = `opened=${opened} api=${api}`; }
      else if (t.id === "P5") {
        await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
        const item = page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" });
        if (!(await item.isVisible().catch(() => false))) { note = "no Profiles & memory menu in this build"; }
        else { await item.click(); const st = page.getByTestId("graph-status"); await st.filter({ hasText: /ready|unavailable/ }).waitFor({ timeout: 20000 }).catch(() => {});
          note = (await st.innerText().catch(() => "")).slice(0, 140); pass = /: ready/.test(note); }
      }
      else {
        await box.fill(t.goal); await box.press("Enter");
        const deadline = Date.now() + 25000;
        while (Date.now() < deadline) { await page.waitForTimeout(800); if (await page.evaluate(t.check).catch(() => false)) { pass = true; break; }
          const c = page.locator("[data-g4-widget]").getByRole("button", { name: /^(Confirm|Run|Execute|Allow|Approve)\b/ }).last(); if (await c.isVisible().catch(() => false)) await c.click().catch(() => {}); }
        note = `url=${new URL(page.url()).pathname} scrollY=${await page.evaluate(() => Math.round(scrollY)).catch(() => "?")}`;
      }
    } catch (e) { note = "runner error: " + e.message.slice(0, 120); }
    await page.screenshot({ path: `results/${arm}-portfolio-${vpName}-${t.id}.png` }).catch(() => {});
    rows.push({ arm, viewport: vpName, task: t.id, goal: t.goal || "Try it here opens widget", pass, note, errors: errs.slice(0, 3) });
    console.log(`${pass ? "PASS" : "FAIL"} ${arm} ${vpName} ${t.id} ${note}`);
    await ctx.close();
  }
}
fs.writeFileSync(`results/${arm}-portfolio.json`, JSON.stringify(rows, null, 2)); await browser.close();
