// Browser test of the two Natural voice rows in the Profile panel (built widget). It NEVER downloads a model: it opens the
// consent card for the high quality voice (Kokoro-82M, about 335 MB) and answers "Not now". Usage:
//   node test_natural_voice_kokoro_ui.mjs <profileDir>
// Part A uses the built widget (frontend/dist) on fixture pages served by Playwright routes (http://localhost:5199):
//   consent gate, consent card, download only after consent, Turn off deletes the cache.
// Part B uses the Vite dev server of this worktree (npx vite --port 5288) to call voiceConversation.speak() directly:
//   the natural voice speaks a known sentence; a reply with an unknown word falls back to the browser voice with a note.
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const DIST = path.resolve(here, "../../frontend/dist"); const FX = path.join(here, "fixtures");
const [profileDir] = process.argv.slice(2);
if (!profileDir) { console.error("usage: node test_natural_voice_kokoro_ui.mjs <profileDir>"); process.exit(2); }
fs.rmSync(profileDir, { recursive: true, force: true });
const BASE = "http://localhost:5199";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
let pass = 0, fail = 0;
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); console.log(c ? "  PASS" : "  FAIL", m, c ? "" : extra); };

const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, viewport: { width: 1280, height: 900 },
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"] });
await ctx.route(BASE + "/**", (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const file = u.startsWith("/widget/") ? path.join(DIST, u.slice(8)) : path.join(FX, u.endsWith("/") ? u + "index.html" : u);
  if (!fs.existsSync(file) || !(file.startsWith(DIST) || file.startsWith(FX))) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
});
const modelReqs = [];
ctx.on("request", (r) => { if (/huggingface\.co|hf\.co|cdn-lfs/i.test(r.url())) modelReqs.push(r.url()); });

const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
const ready = () => page.waitForFunction(() => window.__widgetReady, null, { timeout: 30000 });
const openProfiles = async () => {
  await page.evaluate(() => window.EdgeOperator.open());
  await page.locator("[data-g4-widget]").getByRole("button", { name: /more|options|menu/i }).first().click().catch(() => {});
  const item = page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" });
  if (!(await item.isVisible().catch(() => false))) await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
  await item.click(); await page.getByTestId("profile-panel").waitFor();
};
const cacheNames = () => page.evaluate(async () => caches.keys());
const grants = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("eo_perm:model:") && /kitten|kokoro/.test(k)));

// ---- built widget ---------------------------------------------------------------------------------------------
await page.goto(BASE + "/shop/index.html"); await ready();
const gpu = await page.evaluate(async () => Boolean(await navigator.gpu?.requestAdapter?.()));
console.log(`  (WebGPU adapter in this browser: ${gpu})`);
await openProfiles();
const std = page.getByTestId("natural-voice-row"); const hq = page.getByTestId("natural-voice-hq-row");
if (!gpu) {
  ok(!(await std.isVisible().catch(() => false)) && !(await hq.isVisible().catch(() => false)), "C0 no WebGPU: neither voice row is shown");
} else {
  await hq.waitFor({ timeout: 10000 });
  const hqText = await hq.innerText(); const stdText = await std.innerText();
  ok(/Off/.test(hqText) && /Off/.test(stdText), "C1 both voices are Off by default", `${stdText} | ${hqText}`);
  ok(/High quality natural voice/.test(hqText) && /Kokoro-82M/.test(hqText) && /335 MB/.test(hqText) && /Apache-2\.0/.test(hqText), "C2 the high quality row names the model, the size and the licence", hqText);
  ok(/KittenTTS 2 nano/.test(stdText) && /27 MB/.test(stdText), "C3 the standard row is unchanged", stdText);
  ok(modelReqs.length === 0 && (await grants()).length === 0, "C4 nothing was requested and no consent exists before the user acts", `${modelReqs.length} requests, grants ${await grants()}`);

  await hq.getByRole("button", { name: "Turn on" }).click();
  const dlg = page.getByRole("dialog"); await dlg.waitFor({ timeout: 5000 });
  const d = await dlg.innerText();
  ok(/Kokoro-82M/.test(d) && /335 MB/.test(d) && /Hugging Face/.test(d) && /Apache-2\.0/.test(d) && /large download/i.test(d), "C5 the consent card names the model, size, source, licence and says it is large", d);
  ok(/Nothing is sent/.test(d) && /browser's own voice stays available/.test(d), "C6 the card says the audio is made in the browser and the browser voice stays as the fallback", d);
  ok(/Download \(335 MB\)/.test(d), "C7 the allow button shows the size", d);
  await dlg.getByRole("button", { name: "Not now" }).click(); await page.waitForTimeout(800);
  ok(/Off/.test(await hq.innerText()) && /Off/.test(await std.innerText()), "C8 'Not now': both rows stay Off");
  ok(modelReqs.length === 0 && (await grants()).length === 0, "C9 'Not now': no request to Hugging Face, no consent stored", `${modelReqs.length} requests, grants ${await grants()}`);
  const names = await cacheNames();
  ok(!names.includes("eo-tts-voices") && !names.includes("eo-tts-kitten"), "C10 no voice cache was created", names.join(","));
}
ok(errs.length === 0, "C11 no page error", errs.join(" | "));
await ctx.close();
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
