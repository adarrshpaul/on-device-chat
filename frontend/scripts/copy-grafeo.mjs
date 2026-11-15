// Copies the GrafeoDB lite engine (Apache-2.0) next to the widget build as dist/grafeo/ (and public/grafeo for dev).
// The widget loads it lazily by URL on the first graph-memory read or write.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, "node_modules/@grafeo-db/wasm-lite");
const ver = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8")).version;
for (const outDir of process.argv.slice(2).length ? process.argv.slice(2) : ["dist/grafeo"]) {
  const out = path.join(root, outDir); fs.mkdirSync(out, { recursive: true });
  for (const f of ["grafeo_wasm_bg.js", "grafeo_wasm_bg.wasm"]) fs.copyFileSync(path.join(src, f), path.join(out, f));
  for (const f of ["LICENSE", "NOTICE"]) fs.copyFileSync(path.join(root, "scripts/grafeo-licence", f), path.join(out, f));
  fs.writeFileSync(path.join(out, "VERSION"), `@grafeo-db/wasm-lite ${ver} (Apache-2.0) https://github.com/GrafeoDB/grafeo\n`);
  console.log(`grafeo ${ver} -> ${outDir}`);
}
