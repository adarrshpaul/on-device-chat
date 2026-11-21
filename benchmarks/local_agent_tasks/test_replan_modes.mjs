// plan_only must block the new replan clicks (open menu, open search, open product). Usage: node test_replan_modes.mjs <base>
import { chromium } from "playwright"; import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:4342"; const b = await chromium.launch(); const rows = [];
for (const [goal, start] of [["go to my cart", "/shop2/index.html"], ["search for headphones", "/shop2/index.html"], ["add the Acme Pro Headphones to cart", "/shop2/results.html?q=headphones"]]) {
  const p = await (await b.newContext()).newPage();
  await p.goto(base + start); await p.waitForFunction(() => window.__widgetReady); await p.evaluate(() => { localStorage.removeItem("fx_cart"); window.EdgeOperator.setPermissionMode("plan_only"); window.EdgeOperator.open(); });
  const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor(); await box.fill(goal); await box.press("Enter"); await p.waitForTimeout(3500);
  const s = await p.evaluate(() => ({ url: location.pathname + location.search, menuOpen: document.getElementById("menu-btn")?.getAttribute("aria-expanded"), searchOpen: document.getElementById("search-btn")?.getAttribute("aria-expanded"), cart: localStorage.getItem("fx_cart"),
    text: ((document.querySelector("[data-g4-widget]")?.shadowRoot || document.querySelector("[data-g4-widget]"))?.textContent || "").match(/Blocked by Permission Mode[^.]*\./)?.[0] || "" }));
  const unchanged = s.url === start && s.menuOpen !== "true" && s.searchOpen !== "true" && !s.cart;
  rows.push({ goal, unchanged, message: s.text }); console.log(`${unchanged ? "BLOCKED" : "CHANGED THE PAGE"}: ${goal} | ${s.text.slice(0, 90)}`);
}
fs.writeFileSync(new URL("./results/replan-modes.json", import.meta.url), JSON.stringify(rows, null, 2)); await b.close();
process.exitCode = rows.every((r) => r.unchanged) ? 0 : 1;
