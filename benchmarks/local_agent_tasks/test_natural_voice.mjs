// Browser test of the opt-in "Natural voice" (KittenTTS 2 nano, WebGPU). Downloads ~24 MB from huggingface.co
// (KittenML/kitten-tts-2-nano) in part B. Usage:
//   node test_natural_voice.mjs <profileDir> [devBase=http://127.0.0.1:5288]
// Part A uses the built widget (frontend/dist) on fixture pages served by Playwright routes (http://localhost:5199):
//   consent gate, consent card, download only after consent, Turn off deletes the cache.
// Part B uses the Vite dev server of this worktree (npx vite --port 5288) to call voiceConversation.speak() directly:
//   the natural voice speaks a known sentence; a reply with an unknown word falls back to the browser voice with a note.
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const DIST = path.resolve(here, "../../frontend/dist"); const FX = path.join(here, "fixtures");
const [profileDir, devBase = "http://127.0.0.1:5288"] = process.argv.slice(2);
if (!profileDir) { console.error("usage: node test_natural_voice.mjs <profileDir> [devBase]"); process.exit(2); }
fs.rmSync(profileDir, { recursive: true, force: true });
const BASE = "http://localhost:5199";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
let pass = 0, fail = 0;
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); console.log(c ? "  PASS" : "  FAIL", m, extra); };

const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, viewport: { width: 1280, height: 900 },
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"] });
await ctx.route(BASE + "/**", (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const file = u.startsWith("/widget/") ? path.join(DIST, u.slice(8)) : path.join(FX, u.endsWith("/") ? u + "index.html" : u);
  if (!fs.existsSync(file) || !(file.startsWith(DIST) || file.startsWith(FX))) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
});
const kittenReqs = [];
ctx.on("request", (r) => { if (/huggingface\.co\/KittenML|hf\.co\/KittenML|cdn-lfs.*kitten/i.test(r.url())) kittenReqs.push(r.url()); });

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
const kittenCache = () => page.evaluate(async () => (await caches.keys()).includes("eo-tts-kitten"));
const status = () => page.getByTestId("natural-voice-status").innerText();

// ---- Part A: built widget --------------------------------------------------------------------------------------
await page.goto(BASE + "/shop/index.html"); await ready();
const gpu = await page.evaluate(async () => Boolean(await navigator.gpu?.requestAdapter?.()));
console.log(`  (WebGPU adapter in this browser: ${gpu})`);
await openProfiles();
const row = page.getByTestId("natural-voice-row");
if (!gpu) {
  ok(!(await row.isVisible().catch(() => false)), "A0 no WebGPU: the Natural voice row is not shown");
} else {
  await row.waitFor({ timeout: 10000 });
  ok(/Off/.test(await status()), "A1 default is Off", await status());
  ok(/KittenTTS 2 nano/.test(await row.innerText()) && /Apache-2\.0/.test(await row.innerText()), "A2 row names the model and licence", await row.innerText());
  ok(kittenReqs.length === 0 && !(await kittenCache()), "A3 no consent: no request to KittenML, no eo-tts-kitten cache", `${kittenReqs.length} requests`);

  await row.getByRole("button", { name: "Turn on" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.waitFor({ timeout: 5000 });
  const dtext = await dlg.innerText();
  ok(/KittenTTS 2 nano/.test(dtext) && /Hugging Face/.test(dtext) && /Apache-2\.0/.test(dtext) && /Nothing is sent/.test(dtext), "A4 consent card shows model, source, licence, data use");
  await dlg.getByRole("button", { name: "Not now" }).click();
  await page.waitForTimeout(800);
  ok(/Off/.test(await status()) && kittenReqs.length === 0 && !(await kittenCache()), "A5 'Not now': still Off, nothing downloaded", `${kittenReqs.length} requests`);

  await row.getByRole("button", { name: "Turn on" }).click();
  // "Download, and don't ask again" stores the grant; "Download (27 MB)" is a one-time grant for this page session only.
  await page.getByRole("dialog").getByRole("button", { name: /don't ask again/ }).click();
  const t0 = Date.now();
  await page.getByTestId("natural-voice-status").filter({ hasText: /On, loaded|Error/ }).waitFor({ timeout: 120000 });
  const loadS = ((Date.now() - t0) / 1000).toFixed(1);
  ok(/On, loaded/.test(await status()), "A6 after consent: downloads, loads and warms up", `${await status()} in ${loadS} s`);
  ok(kittenReqs.length >= 4 && (await kittenCache()), "A7 files come from KittenML and are kept in eo-tts-kitten", `${kittenReqs.length} requests`);

  await page.reload(); await ready(); await openProfiles(); await row.waitFor();
  ok(/^On/.test(await status()), "A8 the choice survives a reload", await status());

  await row.getByRole("button", { name: "Turn off" }).click();
  await page.waitForTimeout(800);
  ok(/Off/.test(await status()) && !(await kittenCache()), "A9 Turn off: Off and the downloaded files are deleted", await status());
  const n = kittenReqs.length;
  await page.reload(); await ready(); await openProfiles(); await row.waitFor(); await page.waitForTimeout(1000);
  ok(/Off/.test(await status()) && kittenReqs.length === n, "A10 after Turn off and reload: no new download", `${kittenReqs.length - n} new requests`);
}

// ---- Part B: speak path (dev server) ---------------------------------------------------------------------------
let devUp = false;
try { devUp = (await fetch(devBase + "/src/lib/voiceConversation.ts")).ok; } catch { devUp = false; }
if (!gpu || !devUp) {
  console.log(`  SKIP part B (${!gpu ? "no WebGPU" : `no dev server at ${devBase}`})`);
} else {
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(devBase + "/");
  const r = await p.evaluate(async () => {
    const perm = await import("/src/lib/permissions.ts");
    perm.grantModel("kitten-tts", "always", "test");
    const { VoiceConversationManager } = await import("/src/lib/voiceConversation.ts");
    const nv = await import("/src/lib/tts/naturalVoice.ts");
    // After an edit, Vite serves the file as naturalVoice.ts?t=..., so the page can hold two copies and vc.speak() would
    // load its own model. Restart Vite when this happens.
    const copies = new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\/naturalVoice\.ts/.test(n))).size;
    const notes = [];
    const vc = new VoiceConversationManager({ onSpeechNote: (n) => notes.push(n) });
    const out = { copies };
    const t0 = performance.now();
    await nv.loadNaturalVoice();
    out.loadMs = Math.round(performance.now() - t0);
    // Time to first audio after the warm-up: the first source start, observed through AudioBufferSourceNode.start.
    let firstStart = 0; const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (!firstStart) firstStart = performance.now(); return orig.apply(this, a); };
    const s0 = performance.now();
    await vc.speak("The cheapest one has a fourteen inch screen.");
    out.ttfaMs = Math.round(firstStart - s0);
    out.engine1 = vc.getSpeechEngine();
    out.notes1 = notes.length;
    AudioBufferSourceNode.prototype.start = orig;
    // Unknown word: the browser voice must speak it and a note must say why. Headless speechSynthesis may never end.
    await Promise.race([vc.speak("I added the Zqxvbn to your cart."), new Promise((res) => setTimeout(res, 4000))]);
    vc.cancelSpeaking();
    out.engine2 = vc.getSpeechEngine();
    out.note2 = notes[0] || "";
    return out;
  });
  ok(r.copies === 1, "B0 one copy of naturalVoice.ts in the dev page (else restart Vite)", `${r.copies} copies`);
  ok(r.engine1 === "natural" && r.notes1 === 0, "B1 natural voice speaks a known sentence", JSON.stringify({ engine: r.engine1, loadMs: r.loadMs, ttfaMs: r.ttfaMs }));
  // Reported, not asserted: no time limit was fixed before this test was written (benchmarks/voice/PLAN.md has none for it).
  console.log(`  INFO B2 first reply after load and warm-up: ${r.ttfaMs} ms to first audio (headless Chromium, load avg ${(await import("node:os")).loadavg()[0].toFixed(0)})`);
  ok(r.engine2 === "browser" && /Zqxvbn/.test(r.note2) && /browser's voice/.test(r.note2), "B3 unknown word: browser voice speaks, note names the word", r.note2);
  await p.close();
}

ok(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
await ctx.close();
console.log(`natural voice: ${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
