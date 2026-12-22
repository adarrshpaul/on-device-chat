// Live voice loop test. Usage: node run.mjs <part: smoke|turns|barge|noise|quiet|click> <profileDir> [voice]
// VOICE=kokoro: replies use Kokoro (consent stored). VOICE=first: no stored consent for it, the test answers the download card. Else the browser voice.
// See PLAN.md. Plays clips into a replaced getUserMedia stream and reads the "voice:*" performance marks of the widget.
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const fe = path.resolve(here, "../../../frontend");
const { chromium } = createRequire(fe + "/package.json")("playwright"); const [,, part, profile, onlyVoice] = process.argv;
const PHRASES = ["what is on this page","go to the pricing section","click the compare plans button","how much does shipping cost","tell me about the return policy","summarize this page for me"];
const VOICES = onlyVoice ? [onlyVoice] : ["Aman","Daniel","Samantha"];
const html = `<!doctype html><html lang=en><meta charset=utf-8><title>Plan shop</title><link rel=stylesheet href="/w/style.css"><main><h1>Plan shop</h1><h2 id=pricing>Pricing</h2><p>Plans cost ten dollars a month.</p><button onclick="this.nextElementSibling.textContent='Two plans compared'">Compare plans</button><p></p><h2 id=shipping>Shipping</h2><p>Shipping costs four dollars.</p><h2 id=returns>Return policy</h2><p>You can return an item in thirty days.</p></main><script src="/w/on-device-chat.min.js"></script></html>`;
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false, viewport: { width: 1100, height: 760 }, args: [...(process.env.MIC_WAV ? ["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream",`--use-file-for-fake-audio-capture=${process.env.MIC_WAV}`] : []), "--autoplay-policy=no-user-gesture-required","--disable-backgrounding-occluded-windows","--disable-renderer-backgrounding","--disable-background-timer-throttling"] });
const p = ctx.pages()[0] || await ctx.newPage(); const errs = [], logs = []; ctx.on("console", m => /warn|error/.test(m.type()) && logs.push(m.text().slice(0, 200))); p.on("pageerror", e => errs.push(e.message.slice(0,200)));
await p.route("http://localhost:4999/**", r => { const u = new URL(r.request().url()).pathname;
  if (u === "/") return r.fulfill({ contentType: "text/html", body: html });
  const f = u.startsWith("/w/") ? path.join(process.env.DIST || path.join(fe, "dist"), u.slice(3)) : u.startsWith("/clips/") ? path.join(here, u) : null;
  if (!f || !fs.existsSync(f)) return r.fulfill({ status: 404, body: "" });
  return r.fulfill({ contentType: f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".wav") ? "audio/wav" : "application/octet-stream", body: fs.readFileSync(f) }); });
if (process.env.MIC_WAV) await p.addInitScript(() => { window.__nativeMic = true; });
await p.addInitScript(([voice, reader]) => {
  if (!voice) localStorage.setItem("eo_natural_voice_off", "1"); else localStorage.removeItem("eo_natural_voice_off");
  if (voice === "kokoro") localStorage.setItem("eo_perm:model:kokoro-tts", JSON.stringify({ decision: "always", at: 1 })); else if (!sessionStorage.eoFirst) { localStorage.removeItem("eo_perm:model:kokoro-tts"); sessionStorage.eoFirst = "1"; }
  localStorage.setItem("eo_perm:voice:mode", JSON.stringify({ decision: "always", choice: "on-device", at: 1 }));
  for (const m of ["whisper-tiny", "whisper-base"]) localStorage.setItem("eo_perm:model:" + m, JSON.stringify({ decision: "always", at: 1 }));
  if (reader) { localStorage.setItem("eo_perm:model:qwen35-reader", JSON.stringify({ decision: "always", at: 1 })); localStorage.setItem("eo_smart_debug", "1"); } else localStorage.removeItem("eo_perm:model:qwen35-reader");
  const T = window.__t = { events: [], ev(n, x) { this.events.push({ n, at: performance.now(), ...x }); } };
  new PerformanceObserver(l => l.getEntries().forEach(e => e.name.startsWith("voice:") && T.events.push({ n: e.name, at: e.startTime }))).observe({ type: "mark", buffered: true });
  let ac, dest; const init = () => { if (!ac) { ac = new AudioContext({ sampleRate: 48000 }); dest = ac.createMediaStreamDestination(); } return ac; };
  if (!window.__nativeMic) navigator.mediaDevices.getUserMedia = async () => { init(); await ac.resume(); return dest.stream.clone(); };
  const c0 = speechSynthesis.cancel.bind(speechSynthesis); speechSynthesis.cancel = () => { if (speechSynthesis.speaking) T.ev("tts-cancel"); c0(); };
  const s0 = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { T.ev("tts-text", { text: u.text }); u.addEventListener("end", () => T.ev("tts-end")); s0(u); };
  // Natural voice output: every sentence with its planned start and length. "gap" is silence that was not planned.
  T.nat = []; T.speaking = () => speechSynthesis.speaking || T.nat.some(n => !n.stopped && performance.now() < n.end);
  const st0 = AudioBufferSourceNode.prototype.start, sp0 = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (when = 0, ...a) { if (this.context !== ac) { const c = this.context, now = performance.now(); const at = now + Math.max(0, when - c.currentTime) * 1000; const prev = T.nat.at(-1); this.__n = { at, end: at + this.buffer.duration * 1000, after: prev && !prev.stopped ? Math.round(at - prev.end) : null }; T.nat.push(this.__n); T.ev("nat-start", { ...this.__n }); } return st0.call(this, when, ...a); };
  AudioBufferSourceNode.prototype.stop = function (...a) { if (this.__n && performance.now() < this.__n.end) { this.__n.stopped = true; T.ev("tts-cancel"); } return sp0.apply(this, a); };
  T.play = async (url, db = -20, gapMs = 0) => { init(); let buf = await ac.decodeAudioData(await (await fetch(url)).arrayBuffer()); let d = buf.getChannelData(0);
    if (gapMs) { let best = Infinity, at = 0; for (let i = Math.floor(d.length * 0.35); i < d.length * 0.7; i += 480) { let e = 0; for (let k = 0; k < 1440; k++) e += (d[i + k] || 0) ** 2; if (e < best) { best = e; at = i + 720; } } const g = Math.round(gapMs * 48); const b2 = ac.createBuffer(1, d.length + g, 48000); b2.getChannelData(0).set(d.subarray(0, at)); b2.getChannelData(0).set(d.subarray(at), at + g); buf = b2; d = b2.getChannelData(0); }
    const rms = Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length); const g = ac.createGain(); g.gain.value = 10 ** (db / 20) / rms;
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(g).connect(dest); const t = ac.currentTime + 0.05; const at = performance.now() + 50; s.start(t);
    T.ev("clip-start", { at }); T.events.at(-1).at = at; const end = at + buf.duration * 1000; await new Promise(r => setTimeout(r, end - performance.now())); T.ev("clip-end"); T.events.at(-1).at = end; return end; };
  T.noise = (db) => { init(); const b = ac.createBuffer(1, 48000 * 2, 48000); const d = b.getChannelData(0); let y = 0; for (let i = 0; i < d.length; i++) { y = 0.9 * y + 0.1 * (Math.random() * 2 - 1); d[i] = y; }
    const rms = Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length); const g = ac.createGain(); g.gain.value = 10 ** (db / 20) / rms; const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.connect(g).connect(dest); s.start(); T.stopNoise = () => s.stop(); };
  T.click = (db) => { init(); const b = ac.createBuffer(1, 2880, 48000); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 10 ** (db / 20) * 1.73; const s = ac.createBufferSource(); s.buffer = b; s.connect(dest); s.start(); T.ev("click"); };
}, [process.env.VOICE || "", Boolean(process.env.READER)]);
const widgetText = () => p.evaluate(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); return ((h?.shadowRoot || h)?.innerText || ""); });
const events = () => p.evaluate(() => window.__t.events); const count = async (n) => (await events()).filter(e => e.n === n).length;
const out0 = {}; async function start() { await p.goto("http://localhost:4999/"); if (process.env.FRESH_READER) out0.removed = await p.evaluate(async () => { let n = 0; const c = await caches.open("transformers-cache"); for (const r of await c.keys()) if (/Qwen3\.5/.test(r.url)) { await c.delete(r); n++; } return n; }); await p.evaluate(() => { window.EdgeOperator.init({ defaultOpen: true }); window.EdgeOperator.open(); });
  const t0 = Date.now(); const mic = p.getByRole("button", { name: "Start voice conversation" }); await mic.waitFor({ timeout: 15000 }); await p.waitForTimeout(800); await mic.click();
  if (process.env.VOICE === "first") { const go = p.getByRole("button", { name: "Start", exact: true }); await go.waitFor({ timeout: 10000 }); out0.card = (await widgetText()).match(/How should I listen[\s\S]{0,420}/)?.[0]; await go.click(); }
  await p.waitForFunction(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); return /listening/i.test((h?.shadowRoot || h)?.innerText || ""); }, null, { timeout: +(process.env.START_MS || 240000) }).catch(async e => { console.error("START FAILED", (await widgetText()).slice(0, 500), JSON.stringify(errs), JSON.stringify(logs.slice(-8))); throw e; }); await p.waitForTimeout(500); return Date.now() - t0; }
async function idle(ms = 20000) { await p.waitForTimeout(300); const until = Date.now() + ms; let q = 0; while (Date.now() < until) { const t = await widgetText(); const sp = await p.evaluate(() => window.__t.speaking()); if (/listening/i.test(t) && !sp) { if (++q >= 3) return true; } else q = 0; await p.waitForTimeout(200); } return false; }
const bubbles = () => p.evaluate(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); const r = h?.shadowRoot || h; return [...r.querySelectorAll('[data-role="user"], .g4-user-bubble, [class*="user"]')].map(e => e.innerText); });
const out = { part, startMs: await start(), rows: [] };
async function turn(clip, db = -20, wait = 15000, gap = 0) { const n0 = (await events()).length; await p.evaluate(([u, d, g]) => window.__t.play(u, d, g), [clip, db, gap]); const until = Date.now() + wait;
  while (Date.now() < until) { const e = (await events()).slice(n0); if (e.some(x => x.n === "voice:audio-start")) break; await p.waitForTimeout(100); }
  const e = (await events()).slice(n0); const end = e.find(x => x.n === "clip-end")?.at; const rel = {}; for (const x of e) if (!(x.n in rel)) rel[x.n] = Math.round(x.at - end); return { rel, said: e.filter(x => x.n === "tts-text").map(x => x.text.slice(0, 160)) }; }
if (part === "start") out.rows.push({ ms: out.startMs });
if (part === "smoke") { out.rows.push(await turn("/clips/Daniel_1.wav")); out.text = (await widgetText()).slice(0, 900); out.bubbles = await bubbles(); out.ev = await events(); await p.screenshot({ path: path.join(process.env.S || here, "smoke.png") }); }
const words = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
const recall = (ref, hyp) => { const h = words(hyp); const r = words(ref); return r.filter(w => { const i = h.indexOf(w); if (i < 0) return false; h.splice(i, 1); return true; }).length / r.length; };
const hush = async () => { await p.evaluate(() => speechSynthesis.cancel()); return idle(process.env.VOICE ? 40000 : 12000); };
const lastBubble = async (n) => { const b = await bubbles(); return b.length > n ? b.at(-1) : null; };
if (part === "turns" || part === "quiet") for (const v of VOICES) for (let i = 1; i <= 6; i++) { const n = (await bubbles()).length;
  const r = await turn(`/clips/${v}_${i}.wav`, part === "quiet" ? -32 : -20, part === "quiet" ? 6000 : 15000); const heard = await lastBubble(n);
  out.rows.push({ v, i, ...r, wordsShown: r.rel["voice:words"] !== undefined && r.rel["voice:words"] < r.rel["voice:silence-gate"], heard, recall: heard ? recall(PHRASES[i - 1], heard) : 0 }); r.idle = await hush(); }
// first: voice starts while the page reader downloads (READER=1 FRESH_READER=1). Then one spoken turn at once, and one after the reader is ready.
if (part === "first") { const t0 = Date.now(); const st = () => p.evaluate(() => window.__eoReader?.()); out.readerAtStart = await st(); out.rows.push(await turn("/clips/Aman_4.wav")); out.readerAfterTurn = await st(); await hush();
  await p.waitForFunction(() => { const s = window.__eoReader?.(); return s && (s.status === "error" || (s.read && !s.reading)); }, null, { timeout: 90000 }).catch(() => {}); out.reader = await st(); out.readerMs = out.startMs + Date.now() - t0; out.asked = { ...(await turn("/clips/reader_1.wav")), model: await p.evaluate(() => window.__eoReaderSaid) }; }
// reader: six turns, then a spoken question that the rules cannot answer. READER=1 also loads the page reader (Qwen3.5-0.8B). GPU memory is the footprint of Chrome's GPU process.
if (part === "reader") { const { execSync } = await import("node:child_process"); const gpu = () => { try { const pid = execSync(`pgrep -f -- "--type=gpu-process.*${path.basename(profile)}"`).toString().trim().split("\n")[0]; return execSync(`footprint -p ${pid} | grep -m1 -i footprint`).toString().trim().slice(0, 120); } catch (e) { return String(e).slice(0, 120); } };
  out.gpuVoice = gpu(); if (process.env.READER) { const t0 = Date.now(); await p.waitForFunction(() => { const s = window.__eoReader?.(); return s && (s.status === "error" || (s.status === "ready" && s.read && !s.reading)); }, null, { timeout: 60000 }).catch(() => {}); out.reader = await p.evaluate(() => window.__eoReader?.()); out.readerWaitMs = Date.now() - t0; out.gpuAll = gpu(); }
  for (let i = 1; i <= 6; i++) { const n = (await bubbles()).length; const r = await turn(`/clips/Aman_${i}.wav`); out.rows.push({ i, ...r, heard: await lastBubble(n) }); await hush(); }
  const n = (await bubbles()).length; out.asked = { ...(await turn("/clips/reader_1.wav")), heard: await lastBubble(n), model: await p.evaluate(() => window.__eoReaderSaid) }; await hush(); out.text = (await widgetText()).slice(-500); out.gpuEnd = gpu(); }
if (part === "barge") for (let i = 1; i <= 6; i++) { await turn("/clips/Samantha_5.wav"); await p.waitForTimeout(700); const n = (await bubbles()).length; const e0 = (await events()).length;
  const speaking = await p.evaluate(() => window.__t.speaking()); const clip = `/clips/Daniel_${i}.wav`; await p.evaluate(u => window.__t.play(u, -20), clip); await p.waitForTimeout(5000);
  const e = (await events()).slice(e0); const st = e.find(x => x.n === "clip-start").at, c = e.find(x => x.n === "tts-cancel"); const heard = await lastBubble(n);
  out.rows.push({ i, speaking, cancelAfterMs: c ? Math.round(c.at - st) : null, heard, recall: heard ? recall(PHRASES[i - 1], heard) : 0 }); await hush(); }
if (part === "noise") for (const db of [null, -50, -40, -35, -30, -25]) { if (db !== null) await p.evaluate(d => window.__t.noise(d), db); await p.waitForTimeout(400); const e0 = (await events()).length; const n = (await bubbles()).length;
  await p.evaluate(() => window.__t.play("/clips/Daniel_2.wav", -20)); await p.waitForTimeout(8000); const e = (await events()).slice(e0); const end = e.find(x => x.n === "clip-end").at; const g = e.find(x => x.n === "voice:silence-gate" && x.at > end - 500);
  out.rows.push({ noiseDb: db, gateMs: g ? Math.round(g.at - end) : null, heard: await lastBubble(n) }); await p.evaluate(() => window.__t.stopNoise?.()); await p.waitForTimeout(2500); await hush(); }
if (part === "click") for (let i = 0; i < 6; i++) { await turn("/clips/Samantha_5.wav"); await p.waitForTimeout(500); const e0 = (await events()).length; const speaking = await p.evaluate(() => window.__t.speaking());
  await p.evaluate(() => window.__t.click(-10)); await p.waitForTimeout(700); out.rows.push({ speaking, stopped: (await events()).slice(e0).some(x => x.n === "tts-cancel") }); await hush(); }
if (part === "pause") for (const v of VOICES) for (let i = 1; i <= 6; i++) { const n = (await bubbles()).length; const e0 = (await events()).length; await p.evaluate(u => window.__t.play(u, -20, 500), `/clips/${v}_${i}.wav`); await p.waitForTimeout(3000);
  const gates = (await events()).slice(e0).filter(x => x.n === "voice:silence-gate").length; const b = (await bubbles()).slice(n); out.rows.push({ v, i, gates, one: gates === 1, heard: b, recall: b.length ? recall(PHRASES[i - 1], b[0]) : 0 }); await hush(); }
if (part === "noiseonly") { await p.evaluate(() => window.__t.noise(-40)); await p.waitForTimeout(10000); out.rows.push({ gates: await count("voice:silence-gate"), sent: (await bubbles()).length }); }
// native: Chrome's own capture path with its noise suppression. The wav (14 s, phrase at 4 s) loops for 45 s.
if (part === "native") { const n = (await bubbles()).length; await p.waitForTimeout(45000); const e = await events(); out.rows.push({ wav: path.basename(process.env.MIC_WAV), gates: e.filter(x => x.n === "voice:silence-gate").length, heard: (await bubbles()).slice(n), settings: "echoCancellation+noiseSuppression requested by the widget" }); }
out.errs = errs; Object.assign(out, out0); out.nat = (await events()).filter(e => e.n === "nat-start").map(e => ({ ms: Math.round(e.end - e.at), after: e.after })); out.browserVoice = await count("tts-text"); out.note = (await widgetText()).match(/[^\n]*(natural voice|browser's voice)[^\n]*/gi); console.log(JSON.stringify(out, null, 1)); await ctx.close();
