// The high quality voice (Kokoro) code that needs no model and no browser. Checks:
//   1 cleanSynthAudio refuses NaN, infinite and silent audio (Kokoro fp16 gave NaN on WebGPU)
//   2 cleanSynthAudio cuts the silence at both ends to the pads, keeps the voice, fades the cuts
//   3 no source file under src/ imports a GPL phonemizer (eSpeak NG), and package.json has no such dependency
//   4 the registry entry for kokoro-tts states the size, licence and source; consent ids match
// Usage: node --experimental-strip-types tests/test_kokoro_voice.mjs
import { cleanSynthAudio } from "../src/lib/tts/audioUtil.ts";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
const throwsWith = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(String(e.message)); } };

const SR = 24000;
const tone = (ms, amp = 0.4) => Float32Array.from({ length: Math.round((ms * SR) / 1000) }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / SR));
const zeros = (ms) => new Float32Array(Math.round((ms * SR) / 1000));
const cat = (...a) => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

// 1 refusals
const withNaN = tone(500); withNaN[1000] = NaN;
const withInf = tone(500); withInf[7] = Infinity;
check("1a NaN sample throws", throwsWith(() => cleanSynthAudio(withNaN, SR), /NaN/));
check("1b infinite sample throws", throwsWith(() => cleanSynthAudio(withInf, SR), /NaN/));
check("1c all zeros throws (silent)", throwsWith(() => cleanSynthAudio(zeros(800), SR), /silent/));
check("1d only below the floor throws (silent)", throwsWith(() => cleanSynthAudio(tone(800, 0.005), SR), /silent/));
check("1e empty input throws", throwsWith(() => cleanSynthAudio(new Float32Array(0), SR), /silent/));
// The fp16 failure: the first 7071 samples were zeros, the rest NaN.
const fp16Like = cat(zeros(295), new Float32Array(65529).fill(NaN));
check("1f the fp16 output shape (zeros then NaN) throws", throwsWith(() => cleanSynthAudio(fp16Like, SR), /NaN/));

// 2 trim: 330 ms of silence, 1 s of voice, 450 ms of silence (the measured Kokoro fp32 shape)
const raw = cat(zeros(330), tone(1000), zeros(450));
const c = cleanSynthAudio(raw, SR);
const ms = (n) => (n / SR) * 1000;
check("2a lead cut is 300 ms (330 - 30 ms pad)", Math.abs(c.leadMs - 300) < 2, `${c.leadMs}`);
check("2b trail cut is 390 ms (450 - 60 ms pad)", Math.abs(c.trailMs - 390) < 2, `${c.trailMs}`);
check("2c kept length is 30 + 1000 + 60 ms", Math.abs(ms(c.audio.length) - 1090) < 2, `${ms(c.audio.length)}`);
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
check("2d the voice keeps its level (peak 0.4)", Math.abs(peak(c.audio) - 0.4) < 0.01, `${peak(c.audio)}`);
check("2e both cuts fade (first and last sample are 0)", c.audio[0] === 0 && c.audio[c.audio.length - 1] === 0);
check("2f the input is not changed", raw[Math.round(0.4 * SR)] !== 0 && raw.length === Math.round(1.78 * SR));
const noPad = cleanSynthAudio(tone(600), SR);
check("2g audio with no silence keeps its length", noPad.audio.length === tone(600).length && noPad.leadMs === 0 && noPad.trailMs === 0, `${noPad.audio.length} ${noPad.leadMs} ${noPad.trailMs}`);
const two = cleanSynthAudio(cat(zeros(300), tone(200), zeros(500), tone(200), zeros(300)), SR);
check("2h a pause inside the voice is kept", ms(two.audio.length) > 30 + 200 + 500 + 200 + 60 - 2, `${ms(two.audio.length)}`);
{
  // The pause between two sentences = end pad + gap + start pad, all read from the source.
  const here0 = dirname(fileURLToPath(import.meta.url));
  const ke = readFileSync(join(here0, "../src/lib/tts/kokoroEngine.ts"), "utf8");
  const au = readFileSync(join(here0, "../src/lib/tts/audioUtil.ts"), "utf8");
  const gapMs = Number(ke.match(/const GAP_S = ([\d.]+)/)?.[1]) * 1000;
  const padStart = Number(au.match(/o\.padStartMs \?\? (\d+)/)?.[1]);
  const padEnd = Number(au.match(/o\.padEndMs \?\? (\d+)/)?.[1]);
  const pause = gapMs + padStart + padEnd;
  check("2i the pause between two sentences is 100 to 200 ms (the untrimmed voice gave about 800 ms)", pause >= 100 && pause <= 200, `${gapMs} + ${padStart} + ${padEnd} = ${pause}`);
}

// 3 no GPL phonemizer in src or dependencies
const here = dirname(fileURLToPath(import.meta.url));
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "assets") walk(p); } else if (/\.(ts|tsx)$/.test(n)) files.push(p); } })(join(here, "../src"));
const gpl = [];
for (const f of files) {
  const t = readFileSync(f, "utf8");
  if (/from\s+["'](?:[^"']*\/)?phonemizer["']|import\(\s*["'](?:[^"']*\/)?phonemizer["']|require\(\s*["']phonemizer["']|espeak-ng/i.test(t.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))) gpl.push(f.slice(f.indexOf("src/")));
}
check("3a no file in src/ imports phonemizer or eSpeak NG", gpl.length === 0, gpl.join(", "));
const pkg = JSON.parse(readFileSync(join(here, "../package.json"), "utf8"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies };
check("3b package.json has no phonemizer or espeak dependency", !Object.keys(deps).some((k) => /phonemizer|espeak/i.test(k)), Object.keys(deps).filter((k) => /phonemizer|espeak/i.test(k)).join(","));

// 4 registry (read as text: modelRegistry.ts imports types.ts, which has an enum that Node cannot strip)
const reg = readFileSync(join(here, "../src/lib/modelRegistry.ts"), "utf8");
const blk = reg.slice(reg.indexOf('"kokoro-tts": {'), reg.indexOf('"whisper-tiny": {'));
const size = Number(blk.match(/sizeMB:\s*(\d+)/)?.[1]);
check("4a registry entry names the model, size, source and licence", /Kokoro-82M/.test(blk) && size >= 330 && size <= 345 && /Hugging Face/.test(blk) && /license: "Apache-2\.0"/.test(blk), blk.slice(0, 400));
check("4b registry entry says the download is large and the voice runs in the browser", /large download/i.test(blk) && /This browser/.test(blk), blk.slice(0, 400));
check("4c the model id type lists kokoro-tts", /ModelId = [^;]*"kokoro-tts"/.test(reg));
const nv = readFileSync(join(here, "../src/lib/tts/naturalVoice.ts"), "utf8");
check("4d the voice is chosen from consent: high quality only when its own consent is on", /naturalVoiceOn\("kokoro"\) \? "kokoro" : naturalVoiceOn\("kitten"\) \? "kitten" : null/.test(nv));
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
