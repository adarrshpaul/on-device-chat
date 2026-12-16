// Measures one TTS candidate in Playwright Chromium, following benchmarks/voice/PLAN.md (frozen).
// Usage: node run_tts.mjs <engine> <profileDir> <outJson> [base=http://127.0.0.1:5288] [--headed] [--chrome]
//   engine: kokoro:webgpu:fp32 | kokoro:webgpu:fp16:kitten (lexicon G2P, no eSpeak) | kokoro:wasm:q8 | kitten:wasm:int8 | kitten:wasm:int4 | kitten:webgpu:int8 | ...
// Run twice with the same profileDir: the first run is "first use" (empty cache, download), the second "cached".
// WAV files of the warm T1 / T3 output go to samples/<engine>_T1.wav and _T3.wav.
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path";
const [engine, profileDir, outFile, base = "http://127.0.0.1:5288"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const headed = process.argv.includes("--headed");
const realChrome = process.argv.includes("--chrome"); // Google Chrome, headed, default flags (no --enable-unsafe-webgpu)
const T1 = "I added the wireless keyboard to your cart.";
const T3 = "I found three laptops on this page. The cheapest one has a fourteen inch screen. Do you want me to open it?";
const ctx = await chromium.launchPersistentContext(profileDir, realChrome ? { channel: "chrome", headless: false, args: ["--autoplay-policy=no-user-gesture-required"] } : { headless: !headed, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"] });
const page = ctx.pages()[0] || (await ctx.newPage());
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("console:", m.text().slice(0, 200)); });
// Bytes actually received from the network (encodedDataLength), per host.
const cdp = await ctx.newCDPSession(page); await cdp.send("Network.enable");
const urls = new Map(); const bytes = {}; const fromCache = { n: 0 };
cdp.on("Network.responseReceived", (e) => { urls.set(e.requestId, e.response.url); if (e.response.fromDiskCache || e.response.fromServiceWorker) fromCache.n++; });
cdp.on("Network.loadingFinished", (e) => { const u = urls.get(e.requestId) || ""; let h = "other"; try { h = new URL(u).host; } catch {} bytes[h] = (bytes[h] || 0) + e.encodedDataLength; });
await page.goto(base + "/", { waitUntil: "load" });
// The engine checks the same consent the Profile panel gives ("model:kitten-tts").
await page.evaluate(() => { for (const id of ["kitten-tts", "kokoro-tts"]) localStorage.setItem("eo_perm:model:" + id, JSON.stringify({ decision: "always", at: Date.now() })); });

const res = await page.evaluate(async ({ engine, T1, T3 }) => {
  const [kind, device, dtype, g2p] = engine.split(":");
  const util = await import("/src/lib/tts/audioUtil.ts");
  const Eng = kind === "kokoro" ? (await import("/bench/tts/kokoroEngine.ts")).KokoroEngine : (await import("/src/lib/tts/kittenEngine.ts")).KittenEngine;
  const eng = kind === "kokoro" ? new Eng({ device, dtype, g2p }) : new Eng({ device, weights: dtype });
  const longtasks = [];
  try { new PerformanceObserver((l) => longtasks.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration })))).observe({ type: "longtask", buffered: true }); } catch {}
  const ac = new AudioContext(); try { await ac.resume(); } catch {}
  const l0 = performance.now(); await eng.load(); const loadMs = performance.now() - l0;
  // One measured call: synth, then hand the buffer to AudioBufferSourceNode.start(). TTFA = call -> start().
  async function once(text) {
    const gaps = []; let lastF = performance.now(); let on = true;
    const tick = (t) => { gaps.push(t - lastF); lastF = t; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const t0 = performance.now();
    const r = await eng.synth(text);
    const buf = ac.createBuffer(1, r.audio.length, r.sampleRate); buf.copyToChannel(r.audio, 0);
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination); src.start(); const tStart = performance.now(); src.stop();
    on = false; await new Promise((ok) => requestAnimationFrame(() => ok()));
    const lt = longtasks.filter((e) => e.s >= t0 - 1 && e.s <= tStart);
    // Signal check (added 2026-12-16 after Kokoro fp16 gave NaN and the old harness timed it anyway). Not part of the timed window.
    let nan = 0, peak = 0; for (let i = 0; i < r.audio.length; i++) { const v = r.audio[i]; if (Number.isNaN(v) || !Number.isFinite(v)) nan++; else if (Math.abs(v) > peak) peak = Math.abs(v); }
    return { ttfaMs: tStart - t0, g2pMs: r.g2pMs, modelMs: r.modelMs, audioS: r.audio.length / r.sampleRate, rtf: (tStart - t0) / 1000 / (r.audio.length / r.sampleRate),
      longTasks: lt.length, longTaskMs: Math.round(lt.reduce((a, e) => a + e.d, 0)), maxRafGapMs: Math.round(Math.max(0, ...gaps)), audio: r.audio, sr: r.sampleRate, phonemes: r.phonemes, missing: r.missing || [], nan, peak, audioOk: nan === 0 && peak >= 0.01 };
  }
  const first = util.splitSentences(T3)[0];
  const cold = await once(T1); // first synth call after load
  const runs = { T1: [], T3whole: [], T3first: [] };
  for (let i = 0; i < 5; i++) { runs.T1.push(await once(T1)); runs.T3whole.push(await once(T3)); runs.T3first.push(await once(first)); }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const sum = (rs) => ({ ttfaMsP50: Math.round(med(rs.map((r) => r.ttfaMs))), ttfaMsMax: Math.round(Math.max(...rs.map((r) => r.ttfaMs))), g2pMsP50: Math.round(med(rs.map((r) => r.g2pMs))), modelMsP50: Math.round(med(rs.map((r) => r.modelMs))), audioS: +rs[0].audioS.toFixed(2), rtfP50: +med(rs.map((r) => r.rtf)).toFixed(3), longTasksMax: Math.max(...rs.map((r) => r.longTasks)), longTaskMsMax: Math.max(...rs.map((r) => r.longTaskMs)), maxRafGapMs: Math.max(...rs.map((r) => r.maxRafGapMs)) });
  const all = [cold, ...runs.T1, ...runs.T3whole, ...runs.T3first];
  const audioCheck = { calls: all.length, badCalls: all.filter((r) => !r.audioOk).length, nanSamplesMax: Math.max(...all.map((r) => r.nan)), peakMin: +Math.min(...all.map((r) => r.peak)).toFixed(3) };
  const wav = (r) => { const b = util.encodeWav(r.audio, r.sr); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  return { audioCheck, loadMs: Math.round(loadMs), crossOriginIsolated: self.crossOriginIsolated, hw: navigator.hardwareConcurrency,
    cold: { ttfaMs: Math.round(cold.ttfaMs), g2pMs: Math.round(cold.g2pMs), modelMs: Math.round(cold.modelMs), maxRafGapMs: cold.maxRafGapMs, longTaskMs: cold.longTaskMs },
    warm: { T1: sum(runs.T1), T3whole: sum(runs.T3whole), T3first: sum(runs.T3first) },
    phonemes: { T1: runs.T1[0].phonemes, T3: runs.T3whole[0].phonemes }, missing: [...new Set([...runs.T1[0].missing, ...runs.T3whole[0].missing])],
    wav: { T1: wav(runs.T1[0]), T3: wav(runs.T3whole[0]) } };
}, { engine, T1, T3 });

const samples = path.join(path.dirname(new URL(import.meta.url).pathname), "samples"); fs.mkdirSync(samples, { recursive: true });
const tag = engine.replace(/:/g, "-") + (realChrome ? "-chrome" : "");
const valid = res.audioCheck.badCalls === 0;
if (valid) for (const k of ["T1", "T3"]) fs.writeFileSync(path.join(samples, `${tag}_${k}.wav`), Buffer.from(res.wav[k], "base64"));
delete res.wav;
const out = { engine, when: new Date().toISOString(), valid, ...(valid ? {} : { invalidReason: `${res.audioCheck.badCalls} of ${res.audioCheck.calls} calls gave NaN or silent audio (max NaN samples ${res.audioCheck.nanSamplesMax}, lowest peak ${res.audioCheck.peakMin}). The timings below are for a run with no usable audio. Do not use them.` }), bytesByHost: bytes, ...res };
console.log(JSON.stringify(out, null, 1)); fs.writeFileSync(outFile, JSON.stringify(out, null, 2)); await ctx.close();
if (!valid) { console.log(`\nFAIL: ${out.invalidReason}\nNo WAV written.`); process.exitCode = 2; }
