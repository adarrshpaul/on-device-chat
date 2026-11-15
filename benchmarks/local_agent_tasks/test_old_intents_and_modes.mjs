// (a) Phrases the older gates own must not be taken by the planner, and must behave like the deployed build.
// (b) plan_only permission mode must block planner actions (cart, files, filters unchanged).
// Usage: node test_old_intents_and_modes.mjs <base> <arm>
import { chromium } from "playwright"; import fs from "node:fs";
const [base = "http://127.0.0.1:4322", arm = "after"] = process.argv.slice(2);
const phrases = ["site tour", "switch to dark mode", "go to top", "scroll to bottom", "what's on my screen", "where is the search box", "hi", "what can you do", "what products are on this page?", "show me around", "find the contact form"];
const browser = await chromium.launch(); const rows = [];
const widgetText = (p) => p.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
for (const phrase of phrases) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const p = await ctx.newPage();
  await p.goto(base + "/shop/search.html?q=headphones"); await p.waitForFunction(() => window.__widgetReady);
  await p.evaluate(() => window.EdgeOperator.open()); const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor();
  const before = await p.evaluate(() => ({ y: Math.round(scrollY), theme: document.documentElement.getAttribute("data-theme") || "" }));
  const t0 = (await widgetText(p)).length;
  await box.fill(phrase); await box.press("Enter"); await p.waitForTimeout(3500);
  const txt = (await widgetText(p)).slice(t0);
  const after = await p.evaluate(() => ({ y: Math.round(scrollY), theme: document.documentElement.getAttribute("data-theme") || "", url: location.pathname + location.search }));
  const planner = /Decided by: Rule planner/.test(txt);
  rows.push({ arm, phrase, planner, before, after, reply: txt.replace(/Routines on this page.*$/, "").slice(0, 160) });
  console.log(`${arm} planner=${planner ? "YES" : "no "} ${phrase.padEnd(32)} y ${before.y}->${after.y} theme '${before.theme}'->'${after.theme}' url ${after.url} | ${txt.slice(0, 90)}`);
  await ctx.close();
}
// plan_only
const modes = [];
for (const [goal, start, check] of [
  ["add the Acme Pro Headphones to cart", "/shop/search.html?q=headphones", () => JSON.parse(localStorage.getItem("fx_cart") || "[]").length === 0],
  ["filter to Acme brand under $100", "/shop/search.html?q=headphones", () => (window.__fxResults || []).length === 3 && !location.search.includes("brand")],
  ["create a new file called hello.js", "/ide/index.html", () => !Object.keys(JSON.parse(localStorage.getItem("fx_files") || "{}")).includes("hello.js")],
  ["search for watch", "/shop/index.html", () => location.pathname.endsWith("/index.html")],
]) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto(base + start); await p.waitForFunction(() => window.__widgetReady);
  if (start.startsWith("/ide")) await p.waitForFunction(() => window.__fxEditor);
  await p.evaluate(() => { localStorage.removeItem("fx_cart"); localStorage.removeItem("fx_files"); window.EdgeOperator.setPermissionMode("plan_only"); window.EdgeOperator.open(); });
  const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor(); await box.fill(goal); await box.press("Enter");
  await p.waitForTimeout(4000);
  const unchanged = await p.evaluate(check).catch(() => false);
  const txt = (await widgetText(p)).match(/(Not done|Not clicked)[^.]*\./)?.[0] || "";
  modes.push({ arm, goal, unchanged, message: txt });
  console.log(`${arm} plan_only ${unchanged ? "BLOCKED (page unchanged)" : "CHANGED THE PAGE"} : ${goal} | ${txt.slice(0, 110)}`);
  await ctx.close();
}
fs.writeFileSync(`results/${arm}-old-intents-and-modes.json`, JSON.stringify({ rows, modes }, null, 2)); await browser.close();
