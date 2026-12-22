// Usage: node run.mjs <widget dist dir> <out.json>
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const fe = path.resolve(here, "../../frontend"); const { chromium } = createRequire(fe + "/package.json")("playwright");
const [,, dist, outFile, set = "cases.json", dir = "pages"] = process.argv; const cases = JSON.parse(fs.readFileSync(path.join(here, set), "utf8")); const b = await chromium.launch(); const rows = new Array(cases.length);
const BAD = /human gaze|keyword score|bm25|inspected element|\(#|\[data-|nth-of-type/i; const NONE = /\b(find|found|not see|n't see|not mention|n't mention|does not say|doesn't say)\b/i;
export const main = t => t.replace(/[*_`>]/g, "").replace(/\s+/g, " ").trim().slice(0, 260);
async function one(c, i) { const x = await b.newContext({ viewport: { width: 1100, height: 700 } }); const p = await x.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message.slice(0, 150)));
  await p.route("http://localhost:4998/**", r => { const u = new URL(r.request().url()).pathname; const f = u.startsWith("/w/") ? path.join(dist, u.slice(3)) : path.join(here, dir, u);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ contentType: { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" }); });
  let reply = ""; try { await p.goto(`http://localhost:4998/${c.p}.html`); await p.evaluate(() => { window.EdgeOperator.init({ defaultOpen: true }); window.EdgeOperator.open(); });
    const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor({ timeout: 15000 }); await p.waitForTimeout(700); await box.fill(c.q); await box.press("Enter"); const u0 = p.url();
    let prev = "", same = 0; for (let k = 0; k < 48 && same < 4; k++) { await p.waitForTimeout(250); const t = await p.evaluate(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); const r = h.shadowRoot || h; const m = [...r.querySelectorAll('.g4-msg-assistant')]; return m.length ? m.at(-1).innerText : ""; }); same = t && t === prev ? same + 1 : 0; prev = t; } reply = prev;
  } catch (e) { errs.push(String(e).slice(0, 200)); }
  const m = main(reply); const has = (c.want || []).every(w => m.toLowerCase().includes(w)); const ok = !!m && !BAD.test(m) && (c.k === "none" ? NONE.test(m) : has); rows[i] = { ...c, ok, reply: m, errs }; await x.close(); }
let n = 0; await Promise.all(Array.from({ length: 5 }, async () => { while (n < cases.length) { const i = n++; await one(cases[i], i); } })); await b.close();
const sum = {}; for (const r of rows) { const k = (r.p === "shop" ? "seen " : "new ") + r.k; sum[k] ??= [0, 0]; sum[k][1]++; if (r.ok) sum[k][0]++; }
fs.writeFileSync(outFile, JSON.stringify({ sum, rows }, null, 1)); console.log(JSON.stringify(sum)); for (const r of rows) console.log(r.ok ? "ok  " : "FAIL", r.k.padEnd(8), r.q, "=>", r.reply.slice(0, 170), r.errs.join("|"));
