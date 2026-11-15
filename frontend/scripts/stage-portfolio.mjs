// Stages this widget build into a checkout of portfolio-showcase (does NOT build, commit or deploy).
// Usage: node scripts/stage-portfolio.mjs <portfolioDir> [--dry-run]
//        node scripts/stage-portfolio.mjs <portfolioDir> --verify-dist   (after `npm run build` in the portfolio)
// - copies dist/on-device-chat.min.js, dist/style.css and dist/grafeo/ into EVERY assets/on-device-chat/0.5.0/
//   folder of the portfolio (public/assets and src/assets both exist; src/assets wins in the Angular build)
// - sets the ?v= cache buster in src/index.html to "0.5.0-<sha256 first 12 of the widget>"
// - --verify-dist fails unless dist/cloudflare serves exactly these bytes under that cache buster
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto"; import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const target = process.argv[2]; const dry = process.argv.includes("--dry-run");
if (!target || !fs.existsSync(path.join(target, "src/index.html"))) { console.error("usage: stage-portfolio.mjs <portfolio-showcase dir> [--dry-run]"); process.exit(2); }
const dist = path.join(root, "dist");
const dests = ["public/assets/on-device-chat/0.5.0", "src/assets/on-device-chat/0.5.0"].map((d) => path.join(target, d)).filter((d) => fs.existsSync(d));
if (!dests.length) dests.push(path.join(target, "public/assets/on-device-chat/0.5.0"));
const sha = crypto.createHash("sha256").update(fs.readFileSync(path.join(dist, "on-device-chat.min.js"))).digest("hex").slice(0, 12);
const shaOf = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const files = ["on-device-chat.min.js", "style.css", ...fs.readdirSync(path.join(dist, "grafeo")).map((f) => `grafeo/${f}`)];
const idx = path.join(target, "src/index.html"); const html = fs.readFileSync(idx, "utf8");
const next = html.replace(/var v = "\?v=0\.5\.0-[0-9a-f]+";/, `var v = "?v=0.5.0-${sha}";`);
if (next === html && !html.includes(`0.5.0-${sha}`)) { console.error("cache-buster line not found in src/index.html"); process.exit(1); }
if (process.argv.includes("--verify-dist")) {
  const out = path.join(target, "dist/cloudflare"); let bad = 0;
  for (const f of files) { const o = path.join(out, "assets/on-device-chat/0.5.0", f);
    if (!fs.existsSync(o) || shaOf(o) !== shaOf(path.join(dist, f))) { bad++; console.error(`MISMATCH ${f}`); } }
  const outHtml = fs.readFileSync(path.join(out, "index.html"), "utf8");
  if (!outHtml.includes(`?v=0.5.0-${sha}`)) { bad++; console.error("dist/cloudflare/index.html has another cache buster"); }
  console.log(bad ? `verify-dist FAILED (${bad})` : `verify-dist OK: ${files.length} files match widget ${sha}`); process.exit(bad ? 1 : 0);
}
console.log(`${dry ? "[dry-run] " : ""}widget sha ${sha}; ${files.length} files -> ${dests.map((d) => path.relative(target, d)).join(", ")}; index.html v=0.5.0-${sha}`);
if (dry) process.exit(0);
for (const dest of dests) {
  fs.mkdirSync(path.join(dest, "grafeo"), { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(dist, f), path.join(dest, f));
}
fs.writeFileSync(idx, next);
