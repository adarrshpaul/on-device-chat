// Real searches in Chromium with the unpacked extension and a temporary profile. It opens no shop and buys nothing.
// Usage: node run_browser.mjs <extension dir> <out dir> [case file]
import { createRequire } from "node:module"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const { chromium } = createRequire(path.resolve(here, "../../frontend/package.json"))("playwright");
const [,, ext, out, file = "live.json"] = process.argv; fs.mkdirSync(out, { recursive: true }); const cases = JSON.parse(fs.readFileSync(path.join(here, file), "utf8")).cases;
async function one(c) {
  const x = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "shop-")), { channel: "chromium", headless: true, viewport: { width: 1200, height: 860 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const p = x.pages()[0]; const sent = []; x.on("request", (r) => { if (/shopify/.test(r.url())) sent.push(r.url()); }); const bad = []; let said = "", ms = 0;
  const text = () => p.evaluate(() => document.querySelector("[data-eo-widget]")?.innerText ?? "");
  const say = async (t, until) => { const b = p.getByPlaceholder(/Ask about anything/); await b.fill(t); await b.press("Enter"); await p.waitForFunction((u) => new RegExp(u).test(document.querySelector("[data-eo-widget]")?.innerText ?? ""), until, { timeout: 20000 }); };
  try {
    await p.goto("https://example.com/"); await p.locator("[data-eo-launcher]").first().click({ timeout: 9000 });
    for (const t of c.turns) await say(t, "Is that okay"); if (sent.length) bad.push("sent before permission");
    const t0 = Date.now(); await say("yes", "Read \\d+ offers|could not get prices"); ms = Date.now() - t0; await p.waitForTimeout(400); said = (await text()).split("I'll remember a yes.").pop().split("Routines on this page")[0]; await p.screenshot({ path: `${out}/${c.id}.png` });
    const prices = [...said.matchAll(/(?:^|\n)\s*(?:\d\.\s*)?([^\d\s]{1,3})([\d,]+(?:\.\d+)?) at /g)].map((m) => [m[1], Number(m[2].replace(/,/g, ""))]);
    if (/could not get prices/.test(said)) bad.push("search failed");
    if (c.none ? prices.length : !prices.length) bad.push(`${prices.length} offers`);
    for (const [k, n] of prices) { if (k !== c.cur) bad.push(`currency ${k}`); if (c.max && n > c.max) bad.push(`${n} over the limit`); if (c.min && n < c.min) bad.push(`${n} too low to be real`); }
  } catch (e) { bad.push(String(e.message).slice(0, 160)); said = await text().catch(() => ""); } finally { await Promise.race([x.close(), new Promise((r) => setTimeout(r, 3000))]); }
  return { id: c.id, ok: !bad.length, bad, ms, said };
}
const rows = [], q = [...cases]; await Promise.all(Array.from({ length: 2 }, async () => { while (q.length) rows.push(await one(q.shift())); })); rows.sort((a, b) => (a.id < b.id ? -1 : 1));
fs.writeFileSync(`${out}/results.json`, JSON.stringify(rows, null, 1)); for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.ms}ms ${r.bad.join("; ")}\n${r.said.replace(/\n+/g, " | ")}\n`); console.log(`${rows.filter((r) => r.ok).length}/${rows.length}`); process.exit(0);
