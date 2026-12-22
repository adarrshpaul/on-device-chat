// Speaks spoken.json with 6 macOS voices, adds noise to a copy, transcribes both with the widget's Whisper tiny, writes heard.json.
// Usage: node transcribe.mjs <chrome profile that has the model> <clip dir>
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { execFile } from "node:child_process"; import { promisify } from "node:util"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), fe = path.resolve(here, "../../frontend"), sh = promisify(execFile); const { chromium } = createRequire(fe + "/package.json")("playwright");
const [,, profile, clips] = process.argv; const V = ["Aman", "Rishi", "Daniel", "Samantha", "Karen", "Moira"]; const spoken = JSON.parse(fs.readFileSync(here + "/spoken.json", "utf8"));
const jobs = spoken.flatMap((c, i) => V.map(v => ({ i, v, f: path.join(clips, `${i}_${v}.wav`) }))); let n = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (n < jobs.length) { const j = jobs[n++]; if (!fs.existsSync(j.f)) await sh("say", ["-v", j.v, "-o", j.f, "--data-format=LEI16@16000", spoken[j.i].say]); } }));
const cdn = fs.readFileSync(fe + "/src/lib/modelLoader.ts", "utf8").match(/https:\/\/[^"'`]*transformers[^"'`]*/)[0];
const x = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false }); const p = await x.newPage(); p.on("framenavigated", f => f === p.mainFrame() && console.error("nav", f.url()));
await p.route("http://localhost:4999/**", r => { const f = path.join(clips, path.basename(new URL(r.request().url()).pathname)); return f.endsWith(".wav") ? r.fulfill({ contentType: "audio/wav", body: fs.readFileSync(f) }) : r.fulfill({ contentType: "text/html", body: "<title>t</title>" }); });
await p.goto("http://localhost:4999/"); await p.evaluate(async u => { const t = await import(u); window.asr = await t.pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny", { device: "webgpu", dtype: "fp32" }); window.ac = new OfflineAudioContext(1, 16000, 16000); }, cdn);
const part = path.join(clips, "partial.json"); const out = fs.existsSync(part) ? JSON.parse(fs.readFileSync(part, "utf8")) : []; const t0 = Date.now();
for (const j of jobs.slice(out.length / 2)) { if (Date.now() - t0 > 100000) break; const [clean, noisy] = await p.evaluate(async f => { const d = (await ac.decodeAudioData(await (await fetch("/" + f)).arrayBuffer())).getChannelData(0); const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length);
    let s = [...f].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), y = 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; const w = Float32Array.from(d, () => (y = 0.9 * y + 0.1 * rnd())); const wr = Math.sqrt(w.reduce((a, b) => a + b * b, 0) / w.length);
    const m = Float32Array.from(d, (v, k) => v + w[k] * rms / wr * 0.5); return [(await asr(Float32Array.from(d))).text.trim(), (await asr(m)).text.trim()]; }, path.basename(j.f)); // noise 6 dB below speech
  out.push({ i: j.i, v: j.v, noise: false, heard: clean }, { i: j.i, v: j.v, noise: true, heard: noisy }); if (out.length % 20 === 0) fs.writeFileSync(part, JSON.stringify(out)); }
fs.writeFileSync(part, JSON.stringify(out)); if (out.length < jobs.length * 2) { console.log("partial", out.length); await x.close(); process.exit(3); }
await x.close(); fs.writeFileSync(here + "/heard.json", JSON.stringify(out)); console.log(out.length, "transcripts");
