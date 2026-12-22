// Live voice loop test. Usage: node run.mjs <part: smoke|turns|barge|noise|quiet|click> <profileDir> [voice]
// See PLAN.md. Plays clips into a replaced getUserMedia stream and reads the "voice:*" performance marks of the widget.
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const fe = path.resolve(here, "../../../frontend");
const { chromium } = createRequire(fe + "/package.json")("playwright"); const [,, part, profile, onlyVoice] = process.argv;
const PHRASES = ["what is on this page","go to the pricing section","click the compare plans button","how much does shipping cost","tell me about the return policy","summarize this page for me"];
const VOICES = onlyVoice ? [onlyVoice] : ["Aman","Daniel","Samantha"];
const html = `<!doctype html><html lang=en><meta charset=utf-8><title>Plan shop</title><link rel=stylesheet href="/w/style.css"><main><h1>Plan shop</h1><h2 id=pricing>Pricing</h2><p>Plans cost ten dollars a month.</p><button onclick="this.nextElementSibling.textContent='Two plans compared'">Compare plans</button><p></p><h2 id=shipping>Shipping</h2><p>Shipping costs four dollars.</p><h2 id=returns>Return policy</h2><p>You can return an item in thirty days.</p></main><script src="/w/on-device-chat.min.js"></script></html>`;
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false, viewport: { width: 1100, height: 760 }, args: [...(process.env.MIC_WAV ? ["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream",`--use-file-for-fake-audio-capture=${process.env.MIC_WAV}`] : []), "--autoplay-policy=no-user-gesture-required","--disable-backgrounding-occluded-windows","--disable-renderer-backgrounding","--disable-background-timer-throttling"] });
const p = ctx.pages()[0] || await ctx.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message.slice(0,200)));
await p.route("http://localhost:4999/**", r => { const u = new URL(r.request().url()).pathname;
  if (u === "/") return r.fulfill({ contentType: "text/html", body: html });
  const f = u.startsWith("/w/") ? path.join(fe, "dist", u.slice(3)) : u.startsWith("/clips/") ? path.join(here, u) : null;
  if (!f || !fs.existsSync(f)) return r.fulfill({ status: 404, body: "" });
  return r.fulfill({ contentType: f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".wav") ? "audio/wav" : "application/octet-stream", body: fs.readFileSync(f) }); });
if (process.env.MIC_WAV) await p.addInitScript(() => { window.__nativeMic = true; });
await p.addInitScript(() => {
  localStorage.setItem("eo_perm:voice:mode", JSON.stringify({ decision: "always", choice: "on-device", at: 1 }));
  localStorage.setItem("eo_perm:model:whisper-tiny", JSON.stringify({ decision: "always", at: 1 }));
  const T = window.__t = { events: [], ev(n, x) { this.events.push({ n, at: performance.now(), ...x }); } };
  new PerformanceObserver(l => l.getEntries().forEach(e => e.name.startsWith("voice:") && T.events.push({ n: e.name, at: e.startTime }))).observe({ type: "mark", buffered: true });
  let ac, dest; const init = () => { if (!ac) { ac = new AudioContext({ sampleRate: 48000 }); dest = ac.createMediaStreamDestination(); } return ac; };
  if (!window.__nativeMic) navigator.mediaDevices.getUserMedia = async () => { init(); await ac.resume(); return dest.stream.clone(); };
  const c0 = speechSynthesis.cancel.bind(speechSynthesis); speechSynthesis.cancel = () => { if (speechSynthesis.speaking) T.ev("tts-cancel"); c0(); };
  const s0 = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { T.ev("tts-text", { text: u.text }); u.addEventListener("end", () => T.ev("tts-end")); s0(u); };
  T.play = async (url, db = -20) => { init(); const buf = await ac.decodeAudioData(await (await fetch(url)).arrayBuffer()); const d = buf.getChannelData(0);
    const rms = Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length); const g = ac.createGain(); g.gain.value = 10 ** (db / 20) / rms;
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(g).connect(dest); const t = ac.currentTime + 0.05; const at = performance.now() + 50; s.start(t);
    T.ev("clip-start", { at }); T.events.at(-1).at = at; const end = at + buf.duration * 1000; await new Promise(r => setTimeout(r, end - performance.now())); T.ev("clip-end"); T.events.at(-1).at = end; return end; };
  T.noise = (db) => { init(); const b = ac.createBuffer(1, 48000 * 2, 48000); const d = b.getChannelData(0); let y = 0; for (let i = 0; i < d.length; i++) { y = 0.9 * y + 0.1 * (Math.random() * 2 - 1); d[i] = y; }
    const rms = Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length); const g = ac.createGain(); g.gain.value = 10 ** (db / 20) / rms; const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.connect(g).connect(dest); s.start(); T.stopNoise = () => s.stop(); };
  T.click = (db) => { init(); const b = ac.createBuffer(1, 2880, 48000); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 10 ** (db / 20) * 1.73; const s = ac.createBufferSource(); s.buffer = b; s.connect(dest); s.start(); T.ev("click"); };
});
const widgetText = () => p.evaluate(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); return ((h?.shadowRoot || h)?.innerText || ""); });
const events = () => p.evaluate(() => window.__t.events); const count = async (n) => (await events()).filter(e => e.n === n).length;
async function start() { await p.goto("http://localhost:4999/"); await p.evaluate(() => { window.EdgeOperator.init({ defaultOpen: true }); window.EdgeOperator.open(); });
  const t0 = Date.now(); const mic = p.getByRole("button", { name: "Start voice conversation" }); await mic.waitFor({ timeout: 15000 }); await p.waitForTimeout(800); await mic.click();
  await p.waitForFunction(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); return /listening/i.test((h?.shadowRoot || h)?.innerText || ""); }, null, { timeout: 100000 }); await p.waitForTimeout(500); return Date.now() - t0; }
async function idle(ms = 20000) { const until = Date.now() + ms; let q = 0; while (Date.now() < until) { const t = await widgetText(); const sp = await p.evaluate(() => speechSynthesis.speaking); if (/listening/i.test(t) && !sp) { if (++q >= 3) return true; } else q = 0; await p.waitForTimeout(200); } return false; }
const bubbles = () => p.evaluate(() => { const h = document.querySelector("[data-g4-widget],#edge-operator-root"); const r = h?.shadowRoot || h; return [...r.querySelectorAll('[data-role="user"], .g4-user-bubble, [class*="user"]')].map(e => e.innerText); });
const out = { part, startMs: await start(), rows: [] };
async function turn(clip, db = -20, wait = 15000) { const n0 = (await events()).length; await p.evaluate(([u, d]) => window.__t.play(u, d), [clip, db]); const until = Date.now() + wait;
  while (Date.now() < until) { const e = (await events()).slice(n0); if (e.some(x => x.n === "voice:audio-start")) break; await p.waitForTimeout(100); }
  const e = (await events()).slice(n0); const end = e.find(x => x.n === "clip-end")?.at; const rel = {}; for (const x of e) if (!(x.n in rel)) rel[x.n] = Math.round(x.at - end); return { rel, said: e.filter(x => x.n === "tts-text").map(x => x.text.slice(0, 160)) }; }
if (part === "smoke") { out.rows.push(await turn("/clips/Daniel_1.wav")); out.text = (await widgetText()).slice(0, 900); out.bubbles = await bubbles(); out.ev = await events(); await p.screenshot({ path: path.join(process.env.S || here, "smoke.png") }); }
const words = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
const recall = (ref, hyp) => { const h = words(hyp); const r = words(ref); return r.filter(w => { const i = h.indexOf(w); if (i < 0) return false; h.splice(i, 1); return true; }).length / r.length; };
const hush = async () => { await p.evaluate(() => speechSynthesis.cancel()); return idle(12000); };
const lastBubble = async (n) => { const b = await bubbles(); return b.length > n ? b.at(-1) : null; };
if (part === "turns" || part === "quiet") for (const v of VOICES) for (let i = 1; i <= 6; i++) { const n = (await bubbles()).length;
  const r = await turn(`/clips/${v}_${i}.wav`, part === "quiet" ? -32 : -20, part === "quiet" ? 6000 : 15000); const heard = await lastBubble(n);
  out.rows.push({ v, i, ...r, heard, recall: heard ? recall(PHRASES[i - 1], heard) : 0 }); r.idle = await hush(); }
if (part === "barge") for (let i = 1; i <= 6; i++) { await turn("/clips/Samantha_5.wav"); await p.waitForTimeout(700); const n = (await bubbles()).length; const e0 = (await events()).length;
  const speaking = await p.evaluate(() => speechSynthesis.speaking); const clip = `/clips/Daniel_${i}.wav`; await p.evaluate(u => window.__t.play(u, -20), clip); await p.waitForTimeout(5000);
  const e = (await events()).slice(e0); const st = e.find(x => x.n === "clip-start").at, c = e.find(x => x.n === "tts-cancel"); const heard = await lastBubble(n);
  out.rows.push({ i, speaking, cancelAfterMs: c ? Math.round(c.at - st) : null, heard, recall: heard ? recall(PHRASES[i - 1], heard) : 0 }); await hush(); }
if (part === "noise") for (const db of [null, -50, -40, -35, -30, -25]) { if (db !== null) await p.evaluate(d => window.__t.noise(d), db); await p.waitForTimeout(400); const e0 = (await events()).length; const n = (await bubbles()).length;
  await p.evaluate(() => window.__t.play("/clips/Daniel_2.wav", -20)); await p.waitForTimeout(8000); const e = (await events()).slice(e0); const end = e.find(x => x.n === "clip-end").at; const g = e.find(x => x.n === "voice:silence-gate" && x.at > end - 500);
  out.rows.push({ noiseDb: db, gateMs: g ? Math.round(g.at - end) : null, heard: await lastBubble(n) }); await p.evaluate(() => window.__t.stopNoise?.()); await p.waitForTimeout(2500); await hush(); }
if (part === "click") for (let i = 0; i < 6; i++) { await turn("/clips/Samantha_5.wav"); await p.waitForTimeout(500); const e0 = (await events()).length; const speaking = await p.evaluate(() => speechSynthesis.speaking);
  await p.evaluate(() => window.__t.click(-10)); await p.waitForTimeout(700); out.rows.push({ speaking, stopped: (await events()).slice(e0).some(x => x.n === "tts-cancel") }); await hush(); }
// native: Chrome's own capture path with its noise suppression. The wav (14 s, phrase at 4 s) loops for 45 s.
if (part === "native") { const n = (await bubbles()).length; await p.waitForTimeout(45000); const e = await events(); out.rows.push({ wav: path.basename(process.env.MIC_WAV), gates: e.filter(x => x.n === "voice:silence-gate").length, heard: (await bubbles()).slice(n), settings: "echoCancellation+noiseSuppression requested by the widget" }); }
out.errs = errs; console.log(JSON.stringify(out, null, 1)); await ctx.close();
