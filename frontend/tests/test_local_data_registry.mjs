// Fails when src/ opens an IndexedDB database or a storage key that the export/delete registry does not cover.
import fs from "node:fs"; import path from "node:path";
const root = new URL("../src/", import.meta.url).pathname;
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) && files.push(p); } })(root);
const reg = fs.readFileSync(path.join(root, "lib/memory/localData.ts"), "utf8");
const listed = new Set([...reg.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]).concat(["eo_profiles", "eo_graph_memory"]));
let fail = 0;
for (const f of files) {
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(/(?:dbName|DB_NAME)\s*=\s*"([^"]+)"|indexedDB\.open\("([^"]+)"/g)) {
    const n = m[1] || m[2]; if (!listed.has(n)) { fail++; console.log(`  FAIL ${path.relative(root, f)}: IndexedDB "${n}" not in localData.ts PERSONAL_IDB`); }
  }
  for (const m of s.matchAll(/(?:local|session)Storage\.setItem\(\s*[`"']([^`"'$]+)/g)) {
    const k = m[1]; if (!/^(eo_|g4_)/.test(k) && k !== "theme") { fail++; console.log(`  FAIL ${path.relative(root, f)}: storage key "${k}" has no eo_/g4_ prefix`); }
  }
  for (const m of s.matchAll(/caches\.open\("([^"]+)"/g)) if (!reg.includes(`"${m[1]}"`)) { fail++; console.log(`  FAIL cache "${m[1]}" not in MODEL_CACHES`); }
}
console.log(`${files.length} files scanned, ${fail} unregistered stores`); process.exitCode = fail ? 1 : 0;
