/**
 * Real-browser check of local vector memory with the REAL EntityDB and real IndexedDB.
 *
 * What it proves:
 *  1. Loading EntityDB through the build alias makes ZERO network requests (no model download, no
 *     /huggingface/* request on the host origin). Every non-localhost request is aborted and counted.
 *  2. Round trip in IndexedDB: remember -> recall, and it survives a page reload.
 *  3. Records written by another EntityDB user in the same store are not recalled and not cleared.
 *  4. A host row EntityDB cannot scan (BigUint64Array vector) gives an error status and an empty
 *     recall, then memory works again after that row is removed.
 *  5. EntityDB's own text methods are disabled (they throw the shim's message).
 *
 * What it does NOT prove: recall quality with the real MiniLM model. The embedder here is a
 * deterministic hash embedder. See the fact file for the open real-model check.
 *
 * Run: node tests/e2e/vector_memory_browser.mjs
 */
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { build, loadConfigFromFile } from "vite";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-harness-"));

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

// Build the harness with the alias that the real library config uses.
const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, path.join(root, "vite.config.ts"), root);
const alias = loaded?.config?.resolve?.alias;
assert.ok(alias && alias["@xenova/transformers"], "vite.config.ts must alias @xenova/transformers");
await build({
  configFile: false,
  root,
  logLevel: "error",
  resolve: { alias },
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    outDir,
    emptyOutDir: true,
    lib: { entry: path.join(root, "tests/e2e/vector_memory/entry.ts"), formats: ["iife"], name: "VMHarness", fileName: () => "vm.js" },
  },
});

const server = http.createServer((req, res) => {
  if (req.url === "/vm.js") {
    res.setHeader("content-type", "text/javascript");
    res.end(fs.readFileSync(path.join(outDir, "vm.js")));
  } else {
    res.setHeader("content-type", "text/html");
    res.end('<!doctype html><meta charset="utf-8"><title>vm</title><script src="/vm.js"></script><body>vm</body>');
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const requests = [];
const blocked = [];
await page.route("**/*", (route) => {
  const url = route.request().url();
  requests.push(url);
  if (!url.startsWith(origin)) {
    blocked.push(url);
    return route.abort();
  }
  return route.continue();
});
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));

console.log("\n=== Vector memory in a real browser (real EntityDB + IndexedDB) ===");
await page.goto(origin + "/");
await page.waitForFunction(() => !!window.__vm);

const setupMem = () =>
  page.evaluate((o) => {
    const { VectorMemory, embedder } = window.__vm;
    window.mem = new VectorMemory({ origin: o });
    window.mem.attachEmbedder(() => embedder);
    window.mem.setEnabled(true);
  }, origin);

await test("importing EntityDB through the alias makes no network request", async () => {
  await setupMem();
  await page.evaluate(() => window.mem.status()); // forces the lazy import of EntityDB
  assert.deepEqual(blocked, [], `unexpected external requests: ${blocked.join(", ")}`);
  assert.ok(!requests.some((u) => new URL(u).pathname.startsWith("/huggingface")), "no /huggingface/* request on the host origin");
  assert.deepEqual(pageErrors, []);
});

await test("round trip in IndexedDB, and it survives a reload", async () => {
  const stored = await page.evaluate(async () => {
    const a = await window.mem.remember({ question: "how do I reset my password", answer: "Use the reset link on the login page.", sessionId: "s1" });
    const b = await window.mem.remember({ question: "what are your shipping times to Canada", answer: "Five to seven business days." });
    return [a, b];
  });
  assert.deepEqual(stored, [true, true]);
  const hits = await page.evaluate(() => window.mem.recall("how do I reset my password"));
  assert.equal(hits[0]?.question, "how do I reset my password");
  assert.ok(!hits.some((h) => h.question.includes("shipping")));

  await page.reload();
  await page.waitForFunction(() => !!window.__vm);
  await setupMem();
  const after = await page.evaluate(() => window.mem.recall("how do I reset my password"));
  assert.equal(after[0]?.question, "how do I reset my password", "memory persisted across reload");
  assert.equal((await page.evaluate(() => window.mem.count())), 2);
});

await test("another EntityDB user's rows are not recalled and not cleared", async () => {
  await page.evaluate(async () => {
    const host = new window.__vm.EntityDB({ vectorPath: "vector" });
    await host.insertManualVectors({
      vector: Array.from(window.__vm.hashEmbed("how do I reset my password")),
      ns: "host-page",
      question: "HOST-ROW",
    });
  });
  const hits = await page.evaluate(() => window.mem.recall("how do I reset my password", { minSimilarity: 0 }));
  assert.ok(!hits.some((h) => h.question === "HOST-ROW"));
  assert.equal(await page.evaluate(() => window.mem.count()), 2);
});

await test("a row EntityDB cannot scan gives an error status and empty recall, then recovers", async () => {
  const badKey = await page.evaluate(async () => {
    const host = new window.__vm.EntityDB({ vectorPath: "vector" });
    return host.insertManualVectors({ vector: new BigUint64Array(6), ns: "host-page", question: "BINARY-ROW" });
  });
  const during = await page.evaluate(async () => ({ hits: await window.mem.recall("how do I reset my password"), status: await window.mem.status() }));
  assert.deepEqual(during.hits, []);
  assert.equal(during.status.active, false);
  assert.match(during.status.reason, /Vector store error/);
  await page.evaluate(async (k) => {
    const host = new window.__vm.EntityDB({ vectorPath: "vector" });
    await host.delete(k);
  }, badKey);
  const after = await page.evaluate(async () => ({ hits: await window.mem.recall("how do I reset my password"), status: await window.mem.status() }));
  assert.equal(after.hits[0]?.question, "how do I reset my password");
  assert.equal(after.status.active, true);
});

await test("clear() removes only this library's rows", async () => {
  const removed = await page.evaluate(() => window.mem.clear());
  assert.equal(removed, 2);
  const left = await page.evaluate(async () => {
    const host = new window.__vm.EntityDB({ vectorPath: "vector" });
    const rows = await host.queryManualVectors(Array.from(window.__vm.hashEmbed("x")), { limit: 100 });
    return rows.map((r) => r.question);
  });
  assert.deepEqual(left, ["HOST-ROW"]);
});

await test("EntityDB's own text methods are disabled by the shim", async () => {
  const msg = await page.evaluate(async () => {
    const host = new window.__vm.EntityDB({ vectorPath: "vector" });
    try {
      await host.insert({ text: "hello" });
      return "no error";
    } catch (e) {
      return String(e);
    }
  });
  assert.match(msg, /vector store only/);
  assert.deepEqual(blocked, [], "still no external request after calling the disabled text method");
});

await browser.close();
server.close();
fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\nResults: ${passed} passed, ${failed} failed (${requests.length} requests, ${blocked.length} external)`);
process.exit(failed ? 1 : 0);
