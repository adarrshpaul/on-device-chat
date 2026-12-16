// Browser test of the opt-in high quality voice (Kokoro-82M fp32, WebGPU) with the REAL model, from a profile that already
// holds the weights. It downloads nothing: the profile is copied to a temp folder first and the test fails if a model file
// is requested from the network. Usage:
//   node test_natural_voice_kokoro.mjs <profileWithKokoroCached> [devBase=http://127.0.0.1:5288]
// Needs the Vite dev server of frontend/ (npx vite --port 5288). The profile must hold fp32 and fp16 (the fp16 check
// needs the fp16 files; without them that check is skipped and said so).
import { chromium } from "playwright"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const [src, devBase = "http://127.0.0.1:5288"] = process.argv.slice(2);
if (!src) { console.error("usage: node test_natural_voice_kokoro.mjs <profileWithKokoroCached> [devBase]"); process.exit(2); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "kokoro-nv-"));
fs.cpSync(src, profile, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); console.log(c ? "  PASS" : "  FAIL", m, c ? "" : extra); };

const ctx = await chromium.launchPersistentContext(profile, { headless: true, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"] });
const reqs = [];
ctx.on("request", (r) => reqs.push(r.url()));
const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
await page.goto(devBase + "/");
const r = await page.evaluate(async () => {
  const out = {};
  const perm = await import("/src/lib/permissions.ts");
  const nv = await import("/src/lib/tts/naturalVoice.ts");
  // The profile may hold consents from earlier benchmark runs: start from a clean state.
  perm.resetDecision("model:kitten-tts"); perm.resetDecision("model:kokoro-tts");
  out.offAtStart = !nv.naturalVoiceOn() && nv.activeNaturalVoice() === null;
  perm.grantModel("kokoro-tts", "always", "test");
  out.kindKokoroOnly = nv.activeNaturalVoice(); out.kittenOnWhenKokoroOnly = nv.naturalVoiceOn("kitten");
  const t0 = performance.now(); await nv.loadNaturalVoice(); out.loadMs = Math.round(performance.now() - t0);
  out.state = nv.getNaturalVoiceState().status;

  // Record what the page plays: start time, length and the silence at both ends of each buffer.
  const played = []; const origStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, ...a) {
    const d = this.buffer.getChannelData(0); const sr = this.buffer.sampleRate; let lead = 0, trail = 0, nan = 0, peak = 0;
    for (let i = 0; i < d.length; i++) { const v = d[i]; if (!Number.isFinite(v)) nan++; else if (Math.abs(v) > peak) peak = Math.abs(v); }
    while (lead < d.length && Math.abs(d[lead]) <= 0.01) lead++;
    while (trail < d.length && Math.abs(d[d.length - 1 - trail]) <= 0.01) trail++;
    played.push({ when: when ?? 0, now: this.context.currentTime, dur: this.buffer.duration, leadMs: lead / sr * 1000, trailMs: trail / sr * 1000, nan, peak });
    return origStart.call(this, when, ...a);
  };
  // Time to the first source start, three warm runs of the one-sentence reply.
  const ttfa = [];
  for (let i = 0; i < 3; i++) { const s = performance.now(); let f = 0; await nv.speakNatural("I added the wireless keyboard to your cart.", 1, () => { f = performance.now(); }); ttfa.push(Math.round(f - s)); }
  out.ttfa = ttfa; out.ttfaMedian = [...ttfa].sort((a, b) => a - b)[1];
  played.length = 0;
  await nv.speakNatural("I found three laptops on this page. The cheapest one has a fourteen inch screen. Do you want me to open it?");
  out.buffers = played.map((p) => ({ dur: +p.dur.toFixed(2), leadMs: Math.round(p.leadMs), trailMs: Math.round(p.trailMs), nan: p.nan, peak: +p.peak.toFixed(2) }));
  out.pausesMs = played.slice(1).map((p, i) => Math.round((p.when - (played[i].when + played[i].dur)) * 1000 + played[i].trailMs + p.leadMs));
  // A word the word list cannot spell: no sound, MissingWordsError.
  const before = played.length;
  try { await nv.speakNatural("The Xyzzyqwerty is here."); out.missing = "no throw"; } catch (e) { out.missing = { name: e.name, words: e.words }; }
  out.playedAfterMissing = played.length - before;
  // The guard: Kokoro fp16 gives NaN on WebGPU. The engine must throw and not play silence.
  try {
    const { KokoroEngine } = await import("/src/lib/tts/kokoroEngine.ts");
    const e16 = new KokoroEngine({ device: "webgpu", dtype: "fp16" }); await e16.load();
    try { await e16.synth("I added the wireless keyboard to your cart."); out.fp16 = "no throw"; } catch (e) { out.fp16 = String(e.message); }
  } catch (e) { out.fp16 = "SKIP: " + String(e.message).slice(0, 120); }
  // Two voices on: high quality speaks. Turn it off: standard is next, its word list stays. Turn that off: files go.
  perm.grantModel("kitten-tts", "always", "test");
  out.kindBoth = nv.activeNaturalVoice();
  await nv.disableNaturalVoice("kokoro");
  out.kindAfterKokoroOff = nv.activeNaturalVoice(); out.kokoroOn = nv.naturalVoiceOn("kokoro");
  const keys1 = await caches.keys();
  out.voicesCacheGone = !keys1.includes("eo-tts-voices");
  const tc = keys1.includes("transformers-cache") ? await (await caches.open("transformers-cache")).keys() : [];
  out.kokoroFilesLeft = tc.filter((q) => q.url.includes("Kokoro-82M")).length;
  out.wordListKept = keys1.includes("eo-tts-kitten") ? (await (await caches.open("eo-tts-kitten")).keys()).some((q) => q.url.includes("cmu_misaki_us.json")) : false;
  await nv.disableNaturalVoice("kitten");
  out.kittenCacheGone = !(await caches.keys()).includes("eo-tts-kitten"); out.anyOn = nv.naturalVoiceOn();
  return out;
});
await ctx.close(); fs.rmSync(profile, { recursive: true, force: true });

console.log("  measured:", JSON.stringify({ loadMs: r.loadMs, ttfaMs: r.ttfa, buffers: r.buffers, audiblePausesMs: r.pausesMs }));
const net = reqs.filter((u) => /huggingface\.co|hf\.co/.test(u) && /\.onnx|\.bin|voices|tokenizer/.test(u));
ok(r.offAtStart, "B0 default: no voice is on");
ok(r.kindKokoroOnly === "kokoro" && r.kittenOnWhenKokoroOnly === false, "B1 consent for kokoro-tts alone makes Kokoro the active voice and does not turn Kitten on", JSON.stringify([r.kindKokoroOnly, r.kittenOnWhenKokoroOnly]));
ok(r.state === "ready", "B2 the voice loads from the cache and warms up", `${r.state} in ${r.loadMs} ms`);
ok(net.length === 0, "B3 no model, voice or tokenizer file was requested from the network", net.join(" "));
ok(!reqs.some((u) => /phonemizer|espeak/i.test(u)), "B4 no phonemizer or eSpeak file was requested", reqs.filter((u) => /phonemizer|espeak/i.test(u)).join(" "));
ok(r.ttfaMedian < 500, `B5 first audio after the call, median of 3 warm runs, under 500 ms (the V1 gate)`, JSON.stringify(r.ttfa));
ok(r.buffers.length === 3 && r.buffers.every((b) => b.nan === 0 && b.peak > 0.2), "B6 a three-sentence reply plays three buffers, no NaN, real level", JSON.stringify(r.buffers));
ok(r.buffers.every((b) => b.leadMs <= 60 && b.trailMs <= 100), "B7 each buffer starts within 60 ms and ends within 100 ms of the voice (untrimmed: about 330 and 450 ms)", JSON.stringify(r.buffers));
ok(r.pausesMs.length === 2 && r.pausesMs.every((p) => p >= 60 && p <= 260), "B8 the audible pause between sentences is 60 to 260 ms (untrimmed: about 800 ms)", JSON.stringify(r.pausesMs));
ok(r.missing?.name === "MissingWordsError" && r.missing.words?.includes("Xyzzyqwerty") && r.playedAfterMissing === 0, "B9 a word the list cannot spell throws MissingWordsError before any sound", JSON.stringify([r.missing, r.playedAfterMissing]));
if (String(r.fp16).startsWith("SKIP")) console.log("  SKIP B10 (fp16 files not in this profile)", r.fp16);
else ok(/no usable audio/.test(String(r.fp16)), "B10 Kokoro fp16 (NaN output on WebGPU) makes the engine throw, not play silence", String(r.fp16));
ok(r.kindBoth === "kokoro" && r.kindAfterKokoroOff === "kitten" && r.kokoroOn === false, "B11 both on: high quality speaks; high quality off: standard is next", JSON.stringify([r.kindBoth, r.kindAfterKokoroOff, r.kokoroOn]));
ok(r.voicesCacheGone && r.kokoroFilesLeft === 0, "B12 turning high quality off deletes the voice file and the Kokoro model files", JSON.stringify([r.voicesCacheGone, r.kokoroFilesLeft]));
ok(r.wordListKept, "B13 the word list stays while the standard voice is on");
ok(r.kittenCacheGone && r.anyOn === false, "B14 turning the last voice off deletes the word list too", JSON.stringify([r.kittenCacheGone, r.anyOn]));
ok(errs.length === 0, "B15 no page error", errs.join(" | "));

// ---- Part C: a 335 MB voice must not hurt the reply when the download fails or is still running ------------------------
// Empty profiles, no cache. Hugging Face requests are aborted (C1) or held open (C2). Nothing is downloaded.
// Vite serves an edited file under a new "?t=" URL, so a page can hold two copies of naturalVoice.ts and the voice loop would
// use another copy than this test. Restart Vite after editing src/ (the same note is in test_natural_voice.mjs).
const copies = (pg) => pg.evaluate(async () => {
  await import("/src/lib/voiceConversation.ts"); await import("/src/lib/tts/naturalVoice.ts");
  return performance.getEntriesByType("resource").filter((e) => /\/naturalVoice\.ts/.test(e.name)).length;
});
async function emptyCtx(routeFn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kokoro-empty-"));
  const c = await chromium.launchPersistentContext(dir, { headless: true, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"] });
  const hf = []; await c.route(/huggingface\.co|\.hf\.co/, (route) => { hf.push(route.request().url()); return routeFn(route); });
  const pg = await c.newPage(); pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(devBase + "/");
  ok((await copies(pg)) === 1, "C0 one copy of naturalVoice.ts in the page (else restart Vite)", `${await copies(pg)} copies`);
  return { c, pg, hf, dir };
}
{ // C1: the download fails. The first reply falls back with a note. The second reply does not start another download.
  const { c, pg, hf, dir } = await emptyCtx((route) => route.abort());
  const r1 = await pg.evaluate(async () => {
    const perm = await import("/src/lib/permissions.ts"); const nv = await import("/src/lib/tts/naturalVoice.ts");
    const { VoiceConversationManager } = await import("/src/lib/voiceConversation.ts");
    perm.resetDecision("model:kitten-tts"); perm.grantModel("kokoro-tts", "always", "test");
    const notes = []; const vc = new VoiceConversationManager({ onSpeechNote: (n) => notes.push(n) });
    const out = {};
    await nv.loadNaturalVoice().then(() => { out.firstLoad = "ok"; }, (e) => { out.firstLoad = "error: " + String(e.message).slice(0, 80); });
    out.state1 = nv.getNaturalVoiceState().status; out.hfAfterFirst = null;
    window.__probe = { notes, vc, nv };
    return out;
  });
  const afterFirst = hf.length;
  const r2 = await pg.evaluate(async () => {
    const { notes, vc, nv } = window.__probe; const t0 = performance.now();
    await Promise.race([vc.speak("I added the keyboard to your cart."), new Promise((res) => setTimeout(res, 4000))]);
    const out = { engine: vc.getSpeechEngine(), note: notes[0] || "", ms: Math.round(performance.now() - t0), state: nv.getNaturalVoiceState().status };
    vc.cancelSpeaking();
    // Turning the voice off and on again starts a fresh try.
    await nv.disableNaturalVoice("kokoro");
    out.stateAfterOff = nv.getNaturalVoiceState().status;
    return out;
  });
  ok(r1.state1 === "error" && afterFirst > 0, "C1a the first load fails when the download is aborted", JSON.stringify([r1, afterFirst]));
  ok(r2.engine === "browser" && /Natural voice did not speak this reply/.test(r2.note), "C1b the reply falls back to the browser voice with a note", JSON.stringify(r2));
  ok(hf.length === afterFirst, "C1c the second reply starts no new download after the failure", `${afterFirst} -> ${hf.length} requests`);
  ok(r2.stateAfterOff === "idle", "C1d turning the voice off clears the error", r2.stateAfterOff);
  await c.close(); fs.rmSync(dir, { recursive: true, force: true });
}
{ // C2: the download is still running. A reply must not wait for it.
  const { c, pg, hf, dir } = await emptyCtx(() => new Promise(() => {})); // never answered
  const r = await pg.evaluate(async () => {
    const perm = await import("/src/lib/permissions.ts"); const nv = await import("/src/lib/tts/naturalVoice.ts");
    const { VoiceConversationManager } = await import("/src/lib/voiceConversation.ts");
    perm.resetDecision("model:kitten-tts"); perm.grantModel("kokoro-tts", "always", "test");
    const notes = []; const vc = new VoiceConversationManager({ onSpeechNote: (n) => notes.push(n) });
    nv.loadNaturalVoice().catch(() => undefined);
    for (let i = 0; i < 50 && nv.getNaturalVoiceState().status !== "loading"; i++) await new Promise((res) => setTimeout(res, 100));
    const out = { state: nv.getNaturalVoiceState().status };
    const t0 = performance.now();
    const spoke = vc.speak("I added the keyboard to your cart.");
    await new Promise((res) => setTimeout(res, 1500));
    out.engineAt1500ms = vc.getSpeechEngine(); out.notes = [...notes]; out.waitedMs = Math.round(performance.now() - t0);
    vc.cancelSpeaking(); await Promise.race([spoke, new Promise((res) => setTimeout(res, 500))]);
    return out;
  });
  ok(r.state === "loading", "C2a the voice is in the loading state while the download runs", JSON.stringify(r));
  ok(r.engineAt1500ms === "browser" && r.notes.some((n) => /still downloading/i.test(n) && /browser's voice/.test(n)), "C2b a reply during the download is spoken by the browser voice, with a note", JSON.stringify(r));
  ok(hf.length > 0, "C2c the download did start (the test held it open)", `${hf.length} requests`);
  await c.close(); fs.rmSync(dir, { recursive: true, force: true });
}
ok(errs.length === 0, "C3 no page error in the whole run", errs.join(" | "));
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
