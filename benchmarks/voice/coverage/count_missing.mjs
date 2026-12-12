// Word-miss rate of the simplified KittenTTS front end (kittenText.ts). Run from frontend/: cp ../benchmarks/voice/coverage/count_missing.mjs ./_c.mjs && node --experimental-strip-types _c.mjs; rm _c.mjs
import fs from "node:fs"; import path from "node:path";
const { kittenG2P } = await import(process.cwd() + "/src/lib/tts/kittenText.ts");
const root = process.cwd() + "/..";
const lex = JSON.parse(fs.readFileSync(root + "/benchmarks/voice/models/kitten/g2p/cmu_misaki_us.json", "utf8"));
const count = (texts) => { let w = 0, m = 0; const miss = new Map(); let lines = 0, linesMiss = 0;
  for (const t of texts) { const words = (t.match(/[A-Za-z][A-Za-z'-]*/g) || []).length; if (!words) continue; const r = kittenG2P(lex, t); lines++; if (r.missing.length) linesMiss++;
    w += words; m += r.missing.length; for (const x of r.missing) miss.set(x, (miss.get(x) || 0) + 1); }
  return { lines, linesWithMissing: linesMiss, words: w, missing: m, pct: +(100 * m / w).toFixed(1), top: [...miss].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}:${v}`).join(" ") }; };
const pages = JSON.parse(fs.readFileSync(root + "/benchmarks/decision_model/pages.json", "utf8"));
const a = [...new Set(Object.values(pages).flatMap((p) => p.candidates.map((c) => c.text)))];
const fx = root + "/benchmarks/local_agent_tasks/fixtures"; const html = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith(".html")) html.push(p); } }; walk(fx);
const b = html.flatMap((p) => fs.readFileSync(p, "utf8").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, "\n").split("\n").map((s) => s.replace(/&[a-z]+;/g, " ").trim()).filter(Boolean));
console.log(JSON.stringify({ pagesJson_inSample: count(a), fixtureHtml_all13: count([...new Set(b)]) }, null, 1));
