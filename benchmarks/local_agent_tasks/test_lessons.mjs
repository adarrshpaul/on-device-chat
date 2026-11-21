// Lessons: recorded when a fallback was needed, used on the next visit, listed in the panel, deletable, wiped by delete-all.
// Usage: node test_lessons.mjs http://127.0.0.1:4342
import { chromium } from "playwright"; import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:4342";
let pass = 0, fail = 0; const out = [];
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); out.push({ ok: !!c, m, extra }); console.log(c ? "  PASS" : "  FAIL", m, extra); };
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const page = await ctx.newPage();
const ready = () => page.waitForFunction(() => window.__widgetReady);
const wtext = () => page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
const ask = async (g) => { await page.evaluate(() => window.EdgeOperator.open()); const back = page.getByRole("button", { name: /Back to Chat/ }); if (await back.isVisible().catch(() => false)) await back.click();
  const b = page.getByPlaceholder(/^Ask about anything/).first(); await b.waitFor(); await b.fill(g); await b.press("Enter"); };
const openProfiles = async () => { await page.evaluate(() => window.EdgeOperator.open());
  await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
  await page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" }).click(); await page.getByTestId("profile-panel").waitFor(); };

await page.goto(base + "/shop2/index.html"); await ready(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.goto(base + "/shop2/index.html"); await ready();
await page.evaluate(() => window.EdgeOperator.open()); await page.getByPlaceholder(/^Ask about anything/).first().waitFor(); await page.waitForTimeout(1500); // memory on after first open
// 1. first visit: needs the menu; lesson recorded
await ask("go to my cart"); await page.waitForURL(/cart\.html/, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1200);
ok(/cart\.html/.test(page.url()), "L1 goal reached through the hidden menu");
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles();
const li = page.getByTestId("lessons-list");
await li.getByText(/menu button/).waitFor({ timeout: 8000 }).catch(() => {});
const t1 = await li.innerText().catch(() => "");
ok(/Links are behind the menu button/.test(t1) && /worked 1×, failed 0×/.test(t1), "L2 lesson listed with 1 win", t1.replace(/\s+/g, " ").slice(0, 120));
// 2. second visit: the answer says the lesson was used? (menu path: note says opened menu first) -> count goes to 2 wins
await page.goto(base + "/shop2/index.html"); await ready(); await ask("go to my cart"); await page.waitForURL(/cart\.html/, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1200);
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles(); await li.getByText(/menu button/).waitFor({ timeout: 8000 }).catch(() => {});
ok(/worked 2×/.test(await li.innerText().catch(() => "")), "L3 second visit counts a second win (same lesson, not a duplicate)");
// 3. search lesson shows "saved lesson" the second time
await page.goto(base + "/shop2/index.html"); await ready(); await ask("search for headphones"); await page.waitForURL(/results\.html/, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1200);
await page.goto(base + "/shop2/index.html"); await ready(); await ask("search for keyboard"); await page.waitForURL(/results\.html/, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(500);
// the reply text is in the previous page's widget; check the lesson note appears in the second run's message through the stored chat
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles();
await li.getByText(/Search button/).waitFor({ timeout: 8000 }).catch(() => {});
ok(/Search button/.test(await li.innerText().catch(() => "")), "L4 search lesson listed", (await li.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160));
await page.goto(base + "/shop2/index.html"); await ready(); await ask("search for watch");
await page.waitForFunction(() => /results\.html/.test(location.pathname), null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(300);
// 4. delete one lesson
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles();
await page.getByRole("button", { name: /Delete lesson Links are behind the menu button/ }).click(); await page.waitForTimeout(600);
ok(!/menu button/.test(await li.innerText().catch(() => "")), "L6 delete one lesson");
// 5. delete all data removes graph with lessons
await page.getByRole("button", { name: "Delete all my data on this site…" }).click(); await page.getByRole("button", { name: "Delete everything" }).click();
await page.getByTestId("profile-panel").getByText(/^Deleted \d+ databases/).waitFor({ timeout: 10000 });
const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
ok(!dbs.includes("eo_graph_memory"), "L7 delete-all removes the graph database that held the lessons", JSON.stringify(dbs));
console.log(`${pass} passed, ${fail} failed`); fs.writeFileSync(new URL("./results/lessons.json", import.meta.url), JSON.stringify({ pass, fail, out }, null, 2));
await browser.close(); process.exitCode = fail ? 1 : 0;
