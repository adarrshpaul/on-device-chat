// Hands-free voice loop with on-device Whisper, end to end in Chromium.
// getUserMedia is replaced by a Web Audio stream that plays <wav> in a loop (1.5 s silence, the spoken goal, 8 s
// silence). Chromium's --use-fake-device-for-media-stream hung on this Mac (2026-12-12), so the real mic device is NOT
// tested; everything after it is (level gate, Whisper on WebGPU, sending, speaking). Checks:
//   1 the mic button asks "How should I listen?" before any audio is captured
//   2 "On this device" loads Whisper and the voice bar says "Whisper on this device"
//   3 the spoken goal arrives as a user message, transcribed on the device (SpeechRecognition never constructed)
//   4 the first reply is spoken once (speechSynthesis.speak called once per reply, not twice)
// Usage: node test_voice_loop_whisper.mjs <profileDir> <wav> [expectWord=page]
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const DIST = path.resolve(here, "../../frontend/dist"); const FX = path.join(here, "fixtures");
const [profileDir, wav, expectWord = "page"] = process.argv.slice(2); const BASE = "http://localhost:5199";
if (!profileDir || !wav) { console.error("usage: test_voice_loop_whisper.mjs <profileDir> <wav> [expectWord]"); process.exit(2); }
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true, viewport: { width: 1280, height: 900 }, permissions: ["microphone"],
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"],
});
await ctx.route(BASE + "/**", (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  if (u === "/__test-audio.wav") return route.fulfill({ status: 200, contentType: "audio/wav", body: fs.readFileSync(path.resolve(wav)) });
  const file = u.startsWith("/widget/") ? path.join(DIST, u.slice(8)) : path.join(FX, u.endsWith("/") ? u + "index.html" : u);
  if (!fs.existsSync(file) || !(file.startsWith(DIST) || file.startsWith(FX))) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
});
await ctx.addInitScript(() => {
  window.__speaks = []; window.__recognitions = 0; window.__gum = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    window.__gum++;
    const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await (await fetch("/__test-audio.wav")).arrayBuffer());
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const dest = ctx.createMediaStreamDestination();
    src.connect(dest); src.start(); return dest.stream;
  };
  const speak = window.speechSynthesis?.speak?.bind(window.speechSynthesis);
  if (speak) window.speechSynthesis.speak = (u) => { window.__speaks.push({ t: Date.now(), text: String(u.text).slice(0, 80) }); return speak(u); };
  for (const k of ["SpeechRecognition", "webkitSpeechRecognition"]) {
    const C = window[k]; if (!C) continue;
    window[k] = class extends C { constructor(...a) { super(...a); window.__recognitions++; } };
  }
});
const checks = {}; const t0 = Date.now(); const p = await ctx.newPage(); const errors = [];
p.on("pageerror", (e) => errors.push(e.message)); const logs = [];
p.on("console", (m) => { const t = m.text(); if (/Voice|useChat|whisper|Whisper|error/i.test(t)) logs.push(`${m.type()}: ${t.slice(0, 200)}`); });
try {
  await p.goto(BASE + "/shop/index.html");
  await p.evaluate(() => { localStorage.setItem("eo_perm_migrated", "1"); localStorage.removeItem("eo_perm:voice:mode"); });
  await p.reload(); await p.waitForFunction(() => window.__widgetReady, null, { timeout: 30000 });
  await p.evaluate(() => window.EdgeOperator.open());
  const w = p.locator("[data-g4-widget]");
  await w.getByRole("button", { name: "Start voice conversation" }).click();
  const dlg = p.getByRole("dialog");
  checks.promptShown = await dlg.getByText("How should I listen?").isVisible({ timeout: 10000 }).catch(() => false);
  await dlg.getByRole("radio", { name: /On this device/ }).click();
  await dlg.getByRole("button", { name: "Start" }).click();
  await w.getByTestId("voice-listen-label").waitFor({ timeout: 300000 });
  checks.listenLabel = await w.getByTestId("voice-listen-label").innerText();
  checks.whisperLoadedS = Math.round((Date.now() - t0) / 1000);
  const tAsk = Date.now();
  // Voice bar samples: text and level-bar heights, so a silent mic or a stuck gate shows in the result.
  checks.bar = [];
  for (let i = 0; i < 12 && !(await p.evaluate(() => window.__speaks.length)); i++) {
    checks.bar.push(await p.evaluate(() => {
      const lab = document.querySelector("[data-testid=voice-listen-label]"); const bar = lab?.closest("div.flex-1")?.parentElement;
      return (bar?.innerText || "").replace(/\s+/g, " ").slice(0, 90) + " | h=" + [...(bar?.querySelectorAll("span.w-1") || [])].map((e) => e.style.height).join(",");
    }));
    await p.waitForTimeout(1000);
  }
  await w.getByText(/what can i do/i).first().waitFor({ timeout: 60000 });
  checks.transcriptS = Math.round((Date.now() - tAsk) / 1000);
  checks.userMessage = await p.evaluate(() => [...document.querySelectorAll("[data-g4-widget] *")].map((e) => e.childElementCount === 0 ? e.textContent : "").filter((x) => /what can i do/i.test(x || "")).slice(0, 2));
  await p.waitForFunction(() => window.__speaks.length > 0, null, { timeout: 60000 });
  await p.waitForTimeout(6000); // a second speak() of the same reply came within milliseconds before the fix
  const speaks = await p.evaluate(() => window.__speaks);
  checks.speaksFirstReply = speaks.filter((s) => s.t - speaks[0].t < 5000).length;
  checks.firstSpoken = speaks[0]?.text;
  checks.recognitionsConstructed = await p.evaluate(() => window.__recognitions);
} catch (e) {
  checks.error = String(e.message || e).split("\n")[0];
  checks.dialog = await p.getByRole("dialog").innerText().catch(() => "");
  checks.webgpu = await p.evaluate(async () => Boolean(await navigator.gpu?.requestAdapter())).catch(() => "n/a");
  await p.screenshot({ path: path.join(here, "results/voice-loop-whisper-fail.png") }).catch(() => {});
}
checks.getUserMediaCalls = await p.evaluate(() => window.__gum).catch(() => -1); checks.pageErrors = errors.slice(0, 3); checks.logs = logs.slice(0, 15);
checks.messages = await p.evaluate(() => [...document.querySelectorAll("[data-g4-widget] [data-role], [data-g4-widget] .g4-msg, [data-g4-widget] [class*=message]")].map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 120)).slice(-6)).catch(() => []);
checks.speaksAll = await p.evaluate(() => window.__speaks).catch(() => []);
const pass = checks.promptShown && /Whisper on this device/.test(checks.listenLabel || "") && checks.userMessage?.length > 0 && checks.speaksFirstReply === 1 && checks.recognitionsConstructed === 0 && !checks.error;
console.log(JSON.stringify(checks, null, 1)); console.log(pass ? "PASS" : "FAIL");
fs.writeFileSync(path.join(here, "results/voice-loop-whisper.json"), JSON.stringify({ when: new Date().toISOString(), pass, checks }, null, 2));
await ctx.close(); process.exit(pass ? 0 : 1);
