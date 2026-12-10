// Injects the widget build into pages of unrelated sites (read-only: open, ask, read the answer) and prints the
// "What is this website and what can I do here?" answer. Checks the overview is built from each page, not from a template.
// Usage: node test_overview_any_site.mjs <url> [<url> ...]
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path";
const dist = path.resolve("../../frontend/dist"); const js = fs.readFileSync(path.join(dist, "on-device-chat.min.js"), "utf8"); const css = fs.readFileSync(path.join(dist, "style.css"), "utf8");
const browser = await chromium.launch(); const rows = [];
for (const url of process.argv.slice(2)) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, bypassCSP: true }); const page = await ctx.newPage(); const r = { url };
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 }); await page.waitForTimeout(2500);
    r.title = await page.title();
    await page.addStyleTag({ content: css }); await page.addScriptTag({ content: js });
    await page.evaluate(() => { window.EdgeOperator.init({ defaultOpen: false, mode: "auto" }); });
    await page.waitForTimeout(800); await page.evaluate(() => window.EdgeOperator.open());
    const box = page.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor({ timeout: 20000 });
    await box.fill("What is this website and what can I do here?"); await box.press("Enter"); await page.waitForTimeout(3000);
    const t = await page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
    const i = t.lastIndexOf("what can I do here?"); r.answer = t.slice(i + 19, i + 19 + 600).replace(/^Instant Actions & Workflows/, "").split("Routines on this page")[0];
  } catch (e) { r.error = e.message.slice(0, 160); }
  rows.push(r); console.log(JSON.stringify(r)); await ctx.close();
}
fs.writeFileSync("results/overview-any-site.json", JSON.stringify(rows, null, 2)); await browser.close();
