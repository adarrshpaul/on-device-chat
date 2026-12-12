// Kitten WebGPU: synth time per call for sentences of lengths not seen before, after load and one warm-up call.
// The V1 "warm" number in RESULTS.md repeats the same sentence; real replies have new lengths. This probe measures that.
// Usage (from benchmarks/local_agent_tasks for playwright, or with NODE_PATH): node run_kitten_novel.mjs <profileDir> <outJson> [base=http://127.0.0.1:5288]
// Real Chrome, headed. Needs the Vite dev server of this worktree. Downloads KittenTTS 2 nano when the profile has no copy.
import { chromium } from "playwright"; import fs from "node:fs"; import os from "node:os";
const [profileDir, outFile, base = "http://127.0.0.1:5288"] = process.argv.slice(2);
const ctx = await chromium.launchPersistentContext(profileDir, { channel: "chrome", headless: false, args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await ctx.newPage(); await p.goto(base + "/");
const TEXTS = ["Ready.", "I added the wireless keyboard to your cart.", "Done.", "The cheapest one has a fourteen inch screen.", "Do you want me to open it?",
  "I found three laptops on this page.", "Your cart has two items.", "I could not find a search box on this page.", "Okay, opening the second result now.",
  "The headphones cost forty nine dollars.", "I added the wireless keyboard to your cart.", "Do you want me to open it?"];
const calls = await p.evaluate(async (texts) => {
  (await import("/src/lib/permissions.ts")).grantModel("kitten-tts", "always", "bench");
  const { KittenEngine } = await import("/src/lib/tts/kittenEngine.ts");
  const e = new KittenEngine({ device: "webgpu", weights: "int8" }); await e.load();
  const seen = new Set(); const out = [];
  for (const t of texts) { const t0 = performance.now(); const s = await e.synth(t); const n = s.phonemes[0].length;
    out.push({ text: t, phonemeChars: n, newLength: !seen.has(n), ms: Math.round(performance.now() - t0) }); seen.add(n); }
  return out;
}, TEXTS);
await ctx.close();
const res = { when: new Date().toISOString(), loadAvg: os.loadavg().map((x) => +x.toFixed(1)), cores: os.cpus().length, browser: "Google Chrome (channel chrome), headed", calls };
fs.writeFileSync(outFile, JSON.stringify(res, null, 1)); for (const c of calls) console.log(c.ms, c.phonemeChars, c.newLength ? "new" : "seen", c.text);
console.log("loadavg", res.loadAvg.join(" "));
