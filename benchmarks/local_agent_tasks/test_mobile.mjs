// Mobile checks at 375x812 (iPhone-size, touch) and 360x640 (small Android). Usage: node test_mobile.mjs <base> <arm>
import { chromium, webkit, devices } from "playwright";
import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:4322"; const arm = process.argv[3] || "after";
const engine = process.argv[4] === "webkit" ? webkit : chromium; const browser = await engine.launch(); const rows = [];
for (const vp of [{ width: 375, height: 812 }, { width: 360, height: 640 }]) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], viewport: vp, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(base + "/shop/search.html?q=headphones"); await page.waitForFunction(() => window.__widgetReady);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.reload(); await page.waitForFunction(() => window.__widgetReady);
  await page.evaluate(() => window.EdgeOperator.open()); await page.waitForTimeout(600);
  const tag = `${arm}-mobile-${vp.width}x${vp.height}`;
  const measure = () => page.evaluate(() => {
    const host = document.querySelector("[data-g4-widget]"); const root = host?.shadowRoot || host;
    const card = root?.querySelector(".g4-window-card"); const r = card?.getBoundingClientRect();
    const input = root?.querySelector("textarea, input[placeholder^='Ask']"); const ir = input?.getBoundingClientRect();
    const small = [...(root?.querySelectorAll("button") || [])].filter((b) => { const x = b.getBoundingClientRect(); return x.width > 0 && x.height > 0 && (x.height < 32 || x.width < 32); }).length;
    const buttons = [...(root?.querySelectorAll("button") || [])].filter((b) => b.getBoundingClientRect().width > 0).length;
    return { vw: innerWidth, vh: innerHeight, pageOverflowX: document.scrollingElement.scrollWidth > innerWidth,
      card: r && { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) },
      cardInside: !!r && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1,
      inputVisible: !!ir && ir.bottom <= innerHeight && ir.top >= 0, inputFontPx: input ? parseFloat(getComputedStyle(input).fontSize) : null,
      buttonsUnder32px: small, buttons };
  });
  const m1 = await measure(); await page.screenshot({ path: `results/${tag}-open.png` });
  // run a task on mobile
  const box = page.getByPlaceholder(/^Ask about anything/).first(); await box.tap(); await box.fill("add the Acme Pro Headphones to cart"); await box.press("Enter");
  await page.waitForTimeout(250);
  const peek = await page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); const c = (h.shadowRoot || h).querySelector(".g4-window-card"); return c ? Math.round(c.getBoundingClientRect().height / innerHeight * 100) : null; });
  await page.screenshot({ path: `results/${tag}-running.png` });
  const added = await page.waitForFunction(() => JSON.parse(localStorage.getItem("fx_cart") || "[]").length === 1, null, { timeout: 20000 }).then(() => true, () => false);
  await page.waitForTimeout(800); const m2 = await measure(); await page.screenshot({ path: `results/${tag}-task.png` });
  // profiles panel
  let panel = null;
  try {
    await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().tap();
    await page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" }).tap();
    await page.getByTestId("profile-panel").waitFor({ timeout: 8000 }); await page.waitForTimeout(800);
    panel = await page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); const p = (h.shadowRoot || h).querySelector("[data-testid=profile-panel]");
      const els = [...p.querySelectorAll("button, input, label.inline-flex")].filter((b) => b.getBoundingClientRect().width > 0);
      const r = p.getBoundingClientRect();
      return { controls: els.length, under44: els.filter((b) => b.getBoundingClientRect().height < 43.5 && !(b.type === "checkbox")).map((b) => (b.textContent || b.getAttribute("aria-label") || b.type).trim().slice(0, 30)), overflowX: p.scrollWidth > p.clientWidth + 1, right: Math.round(r.right) }; });
    await page.screenshot({ path: `results/${tag}-profiles.png` });
  } catch (e) { panel = { error: e.message.slice(0, 120) }; }
  rows.push({ arm, viewport: `${vp.width}x${vp.height}`, open: m1, panelHeightPctWhileRunning: peek, afterTask: m2, taskAdded: added, profiles: panel });
  console.log(JSON.stringify(rows.at(-1)));
  await ctx.close();
}
fs.writeFileSync(`results/${arm}-mobile.json`, JSON.stringify(rows, null, 2)); await browser.close();
