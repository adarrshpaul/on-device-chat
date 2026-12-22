// What `npm publish` would send: the README's files exist, nothing heavy or duplicated, one version, a full licence. Needs a build.
import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), read = (f) => fs.readFileSync(path.join(root, f), "utf8"); const pkg = JSON.parse(read("package.json"));
const raw = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); const pack = Array.isArray(raw) ? raw[0] : raw.files ? raw : Object.values(raw)[0];
const files = new Map(pack.files.map((f) => [f.path, f.size])), readme = read("README.md");
const used = [...readme.matchAll(/npm\/on-device-chat@[^/]+\/([^"\s)]+)/g)].map((m) => m[1]); assert.ok(used.length >= 3, "the README has script tags"); for (const f of used) assert.ok(files.has(f), `README points to ${f}, which is not in the package`);
for (const e of [pkg.main, pkg.module, pkg.types, pkg.jsdelivr, pkg.unpkg, ...Object.values(pkg.exports).flatMap((v) => (typeof v === "string" ? [v] : Object.values(v)))]) assert.ok(files.has(e.replace("./", "")), `${e} is not in the package`);
for (const f of ["dist/grafeo/grafeo_wasm_bg.wasm", "THIRD_PARTY_NOTICES.md", "LICENSE", "README.md"]) assert.ok(files.has(f), `${f} is missing`);
assert.equal([...files.keys()].filter((f) => /\.min\.js$/.test(f)).length, 1, "one script-tag bundle"); assert.ok(pack.unpackedSize < 9e6, `package is ${pack.unpackedSize} bytes`);
assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], "a new runtime dependency makes every install larger: add it on purpose");
assert.ok(read("dist/edge-operator.min.js").includes(`"${pkg.version}"`), "the bundle reports the package version"); assert.ok(readme.includes(`version ${pkg.version.replace(/-.*/, "")}`), "the README names this version");
for (const f of fs.readdirSync(path.join(root, "dist")).filter((n) => /^index-.*\.c?js$/.test(n))) for (const m of read(`dist/${f}`).matchAll(/[^\w.$]import\(([^)"'`]*)\)/g)) assert.ok(m[1].includes("webpackIgnore: true"), `${f}: ${m[0].slice(0, 60)}`);
const licence = read("LICENSE"); assert.ok(/9\. Accepting Warranty/.test(licence) && /APPENDIX/.test(licence), "full Apache-2.0 text"); assert.equal(fs.readFileSync(path.join(root, "../LICENSE"), "utf8"), licence); assert.equal(fs.readFileSync(path.join(root, "../README.md"), "utf8"), readme, "both READMEs are the same");
console.log(`package: ok, ${files.size} files, ${(pack.unpackedSize / 1e6).toFixed(1)} MB unpacked, ${(pack.size / 1e6).toFixed(1)} MB download`);
