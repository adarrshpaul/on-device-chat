// Baseline: window.speechSynthesis in real Google Chrome (headed; headless Chromium has no voices).
// Picks the voice the way voiceConversation.ts does (first English voice with localService, else first English).
// TTFA = speechSynthesis.speak() -> utterance "start" event. Volume is 0 so nothing plays out loud.
// Usage: node run_speechsynthesis.mjs <outJson> [base=http://127.0.0.1:5288]
import { chromium } from "playwright"; import fs from "node:fs";
const [outFile, base = "http://127.0.0.1:5288"] = process.argv.slice(2);
const T1 = "I added the wireless keyboard to your cart.";
const T3 = "I found three laptops on this page. The cheapest one has a fourteen inch screen. Do you want me to open it?";
const browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
await page.goto(base + "/README-voice-bench-blank", { waitUntil: "load" }).catch(() => {}); await page.setContent("<!doctype html><title>tts</title><p>speechSynthesis baseline</p>");
const res = await page.evaluate(async ({ T1, T3 }) => {
  const synth = window.speechSynthesis;
  let voices = synth.getVoices();
  for (let i = 0; i < 50 && voices.length === 0; i++) { await new Promise((r) => setTimeout(r, 100)); voices = synth.getVoices(); }
  const localEn = voices.find((v) => v.lang.startsWith("en") && v.localService === true);
  const voice = localEn || voices.find((v) => v.lang.startsWith("en")) || voices[0];
  function once(text) {
    return new Promise((ok) => {
      const u = new SpeechSynthesisUtterance(text); u.voice = voice; u.volume = 0;
      let tStart = 0; const gaps = []; let last = performance.now(); let on = true;
      const tick = (t) => { gaps.push(t - last); last = t; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
      u.onstart = () => { tStart = performance.now(); };
      u.onend = () => { on = false; ok({ ttfaMs: tStart - t0, spokenS: (performance.now() - tStart) / 1000, maxRafGapMs: Math.max(...gaps) }); };
      u.onerror = (e) => { on = false; ok({ error: e.error }); };
      const t0 = performance.now(); synth.speak(u);
    });
  }
  const first = T3.split(/(?<=[.!?])\s+/)[0];
  const cold = await once(T1);
  const runs = { T1: [], T3whole: [], T3first: [] };
  for (let i = 0; i < 5; i++) { runs.T1.push(await once(T1)); runs.T3whole.push(await once(T3)); runs.T3first.push(await once(first)); }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const sum = (rs) => ({ ttfaMsP50: Math.round(med(rs.map((r) => r.ttfaMs))), ttfaMsMax: Math.round(Math.max(...rs.map((r) => r.ttfaMs))), spokenS: +med(rs.map((r) => r.spokenS)).toFixed(2), maxRafGapMs: Math.round(Math.max(...rs.map((r) => r.maxRafGapMs))) });
  return { voice: { name: voice.name, lang: voice.lang, localService: voice.localService, default: voice.default }, voices: voices.length, localEnVoices: voices.filter((v) => v.lang.startsWith("en") && v.localService).length,
    cold: { ttfaMs: Math.round(cold.ttfaMs) }, warm: { T1: sum(runs.T1), T3whole: sum(runs.T3whole), T3first: sum(runs.T3first) }, ua: navigator.userAgent };
}, { T1, T3 });
const out = { engine: "speechsynthesis", when: new Date().toISOString(), downloadBytes: 0, ...res };
console.log(JSON.stringify(out, null, 1)); fs.writeFileSync(outFile, JSON.stringify(out, null, 2)); await browser.close();
