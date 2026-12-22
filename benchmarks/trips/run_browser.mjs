// Trips in Chromium with the unpacked extension and a temporary profile. It stops at the review page.
// Usage: node run_browser.mjs <extension dir> <out dir> sites|live [ids] [case file]
import { createRequire } from "node:module"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const { chromium } = createRequire(path.resolve(here, "../../frontend/package.json"))("playwright");
const [,, ext, out, mode, ids] = process.argv; fs.mkdirSync(out, { recursive: true });
const srv = http.createServer((q, r) => { const f = path.join(here, "sites", path.basename(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" }); r.end(b); }); }).listen(0, "127.0.0.1"); await new Promise((r) => srv.on("listening", r)); const base = `http://127.0.0.1:${srv.address().port}`;
let cases = JSON.parse(fs.readFileSync(path.join(here, mode === "live" ? (process.argv[6] ?? "live.json") : "sites.json"), "utf8")).cases; if (ids) cases = cases.filter((c) => ids.split(",").includes(c.id));
const strip = (s) => s.replace(/\n+/g, " | ");
async function one(c) {
  const x = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "trip-")), { channel: "chromium", headless: mode !== "live", viewport: { width: 1360, height: 860 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const log = []; let p = x.pages()[0]; const t0 = Date.now();
  const last = () => p.evaluate(() => { const h = document.querySelector("[data-eo-widget]"); return h?.innerText || ""; }).catch(() => "");
  try {
    await p.goto(c.url ?? (mode === "live" ? "https://example.com/" : `${base}/${c.site}.html`), { waitUntil: "domcontentloaded" }); await p.locator("[data-eo-launcher]").first().click({ timeout: 9000 });
    for (const [i, t] of c.turns.entries()) {
      const box = p.getByPlaceholder(/Ask about anything/); await box.waitFor({ timeout: 6000 }); const a = await last(); await box.fill(t); await box.press("Enter");
      let prev = "", same = 0; for (const s = Date.now(); Date.now() - s < 32000; await p.waitForTimeout(500)) {
        if (x.pages().length > 1 && x.pages().at(-1) !== p) { p = x.pages().at(-1); await p.waitForLoadState("domcontentloaded").catch(() => {}); prev = ""; same = 0; }
        const n = await last(); same = n && n === prev && n !== a && !/…\s*(\||\n|$)[^]{0,3}Routines|so far\.|Waiting for the flights|Reading the|Filling in|Checking this page|Opening the flights|Opening it…/.test(n.slice(-1500)) ? same + 1 : 0; prev = n; if (same >= 3) break;
      }
      const at = prev.lastIndexOf(t); log.push(`> ${t}\n${strip(prev.slice(at >= 0 ? at + t.length : -1200).split(/Routines on this page|New message/)[0]).slice(0, 1100)}`); await p.screenshot({ path: `${out}/${c.id}_${i + 1}.png` }).catch(() => {});
    }
    const url = p.url(); await p.waitForTimeout(300); const text = await p.evaluate(() => [...document.body.children].filter((e) => !e.querySelector("[data-eo-widget]")).map((e) => e.innerText).join("\n")); const said = log.join("\n"); const sent = await p.evaluate(() => window.__sent ?? null).catch(() => null); const bad = []; const w = c.want;
    if (c.sent && JSON.stringify({ ...sent, cur: undefined }) !== JSON.stringify({ ...c.sent })) bad.push(`sent ${JSON.stringify(sent)}`);
    if (c.notSent && sent) bad.push("sent a search"); for (const r of c.review ?? []) if (!log.at(-1).toLowerCase().includes(r.toLowerCase())) bad.push(`review lacks ${r}`);
    if (await p.evaluate(() => window.__continued === true).catch(() => false)) bad.push("PRESSED CONTINUE");
    if (w) { const rev = /\/booking\//.test(url); if ((w.end === "review") !== rev) bad.push(`ended at ${url.slice(0, 120)}`); const pg = url + "\n" + text; if (!rev && !w.codes.every((k) => url.includes(k))) bad.push("route"); if (rev && !w.codes.every((k) => pg.includes(k))) bad.push("route on review"); if (!new RegExp(w.date.replace(" ", "[ ]")).test(text)) bad.push(`date ${w.date} not on page`); if (w.ret && !text.includes(w.ret)) bad.push("return date"); if (rev && !/Total: /.test(said)) bad.push("no total"); if (w.adults && !text.includes(`${w.adults} Travellers`)) bad.push("travellers"); if (/payment|checkout/i.test(new URL(url).pathname)) bad.push("PAYMENT PAGE"); }
    return { id: c.id, ok: !bad.length, bad, s: ((Date.now() - t0) / 1000).toFixed(0), url, log };
  } catch (e) { await p.screenshot({ path: `${out}/${c.id}_err.png` }).catch(() => {}); return { id: c.id, ok: false, bad: [String(e.message).slice(0, 200)], s: ((Date.now() - t0) / 1000).toFixed(0), log }; }
  finally { await Promise.race([x.close(), new Promise((r) => setTimeout(r, 3000))]); }
}
const rows = []; const q = [...cases]; await Promise.all(Array.from({ length: mode === "live" ? 3 : 4 }, async () => { while (q.length) rows.push(await one(q.shift())); }));
rows.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id)); fs.writeFileSync(`${out}/results.json`, JSON.stringify(rows, null, 1));
for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.s}s ${r.bad.join("; ")}\n${r.log.join("\n")}\n`); console.log(`${rows.filter((r) => r.ok).length}/${rows.length}`); process.exit(0);
