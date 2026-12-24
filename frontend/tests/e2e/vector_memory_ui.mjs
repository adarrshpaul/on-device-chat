/**
 * UI check of the "Local vector memory" panel in the standalone bundle (real widget, headless Chromium).
 *
 * Builds the standalone bundle with the real vite.standalone.config.ts into a temp folder, serves it
 * on 127.0.0.1, blocks every request that leaves that origin, and checks:
 *  1. Session History shows the panel, Off by default.
 *  2. Switching it On WITHOUT on-device model permission stores only the flag, shows why memory is not
 *     active, and makes no model request (no external request, no /huggingface/* on the host origin).
 *  3. Switching it Off removes the flag again.
 *  4. No uncaught page errors, and no external request except the widget's own jsDelivr stylesheet.
 *
 * Not covered here: switching On WITH permission loads MiniLM (~15 MB from a model host). That path needs
 * network access to the model host and is a separate, opt-in check.
 *
 * Run: node tests/e2e/vector_memory_ui.mjs   (set EO_SHOT_DIR to also save screenshots)
 */
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-ui-"));
const shotDir = process.env.EO_SHOT_DIR;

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

await build({
  root,
  configFile: path.join(root, "vite.standalone.config.ts"),
  logLevel: "error",
  build: { outDir, emptyOutDir: true },
});

const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const file = { "/on-device-chat.min.js": "text/javascript", "/style.css": "text/css" }[url];
  // EO_STYLE_FILE: serve a CSS file that went through `node scripts/scope-css.mjs` (e.g. dist/style.css) so screenshots look like production.
  const diskPath = url === "/style.css" && process.env.EO_STYLE_FILE ? path.resolve(process.env.EO_STYLE_FILE) : path.join(outDir, url.slice(1));
  if (file && fs.existsSync(diskPath)) {
    res.setHeader("content-type", file);
    res.end(fs.readFileSync(diskPath));
  } else if (url === "/") {
    res.setHeader("content-type", "text/html");
    res.end(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Memory UI check</title><link rel="stylesheet" href="/style.css"><body style="background:#fff"><h1>Host page</h1>' +
        '<script src="/on-device-chat.min.js" data-auto-init></script></body>'
    );
  } else {
    res.statusCode = 404;
    res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 420, height: 820 } })).newPage();
const requests = [];
const external = [];
// The standalone widget always asks jsDelivr for its own stylesheet (src/main.tsx, unrelated to models).
// It is blocked like every other external request; only that one known request is tolerated below.
const WIDGET_STYLESHEET = /^https:\/\/cdn\.jsdelivr\.net\/npm\/on-device-chat@[^/]+\/dist\/style\.css$/;
const unexpectedExternal = () => external.filter((u) => !WIDGET_STYLESHEET.test(u));
await page.route("**/*", (route) => {
  const url = route.request().url();
  requests.push(url);
  if (!url.startsWith(origin)) {
    external.push(url);
    // With EO_STYLE_FILE the widget's CDN stylesheet is answered from disk, so screenshots are styled like production.
    if (WIDGET_STYLESHEET.test(url) && process.env.EO_STYLE_FILE) {
      return route.fulfill({ status: 200, contentType: "text/css", body: fs.readFileSync(path.resolve(process.env.EO_STYLE_FILE)) });
    }
    return route.abort();
  }
  return route.continue();
});
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));

console.log("\n=== Local vector memory panel (standalone widget) ===");
await page.goto(origin + "/");
await page.getByRole("button", { name: "More views and settings" }).first().click({ timeout: 20000 });
await page.getByText("Session History", { exact: true }).first().click();
const panel = page.locator("[data-eo-memory-panel]");
await panel.waitFor({ timeout: 10000 });
const toggle = panel.getByRole("switch", { name: "Local vector memory" });

await test("panel is shown in Session History and memory is Off by default", async () => {
  assert.match(await panel.innerText(), /Local vector memory/);
  assert.match(await panel.innerText(), /EntityDB/);
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  assert.equal(await page.evaluate(() => localStorage.getItem("eo_vector_memory")), null);
  if (shotDir) await page.screenshot({ path: path.join(shotDir, "memory_panel_off.png") });
});

await test("switching On without model permission stores the flag, explains why it is inactive, loads no model", async () => {
  assert.equal(await page.evaluate(() => localStorage.getItem("eo_ondevice_model_permission")), null);
  await toggle.click();
  await page.waitForFunction(() => document.querySelector("[data-eo-memory-panel] [role=switch]")?.getAttribute("aria-checked") === "true");
  await panel.getByText(/embedding model/i).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => localStorage.getItem("eo_vector_memory")), "on");
  assert.match(await panel.innerText(), /Clear memory/);
  assert.deepEqual(unexpectedExternal(), [], `unexpected external requests: ${unexpectedExternal().join(", ")}`);
  assert.ok(!requests.some((u) => new URL(u).pathname.startsWith("/huggingface")), "no /huggingface/* request on the host origin");
  if (shotDir) await page.screenshot({ path: path.join(shotDir, "memory_panel_on_no_permission.png") });
});

await test("switching Off removes the flag", async () => {
  await toggle.click();
  await page.waitForFunction(() => document.querySelector("[data-eo-memory-panel] [role=switch]")?.getAttribute("aria-checked") === "false");
  assert.equal(await page.evaluate(() => localStorage.getItem("eo_vector_memory")), null);
});

await test("no uncaught page errors, no external requests during the whole run", async () => {
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(unexpectedExternal(), []);
});

await browser.close();
server.close();
fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\nResults: ${passed} passed, ${failed} failed (${requests.length} requests, ${unexpectedExternal().length} unexpected external)`);
process.exit(failed ? 1 : 0);
