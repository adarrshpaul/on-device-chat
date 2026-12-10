// Decode speed of a model in Chromium + WebGPU (transformers.js 4.3.2 via the widget's Vite dev server).
// Greedy, 64 new tokens, 3 runs, one fixed prompt. Reports time to first token and tokens/s after the first token.
// Usage: node decode_speed.mjs <modelId> <profileDir> <out.json> [base=http://127.0.0.1:5288]
import { chromium } from "playwright"; import fs from "node:fs";
const [modelId, profileDir, outFile, base = "http://127.0.0.1:5288"] = process.argv.slice(2);
const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"] });
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto(base + "/", { waitUntil: "load" });
const res = await page.evaluate(async (id) => {
  const tf = await (await import("/src/lib/modelLoader.ts")).loadTransformers();
  const tok = await tf.AutoTokenizer.from_pretrained(id);
  const model = await tf.AutoModelForCausalLM.from_pretrained(id, { dtype: "q4f16", device: "webgpu" });
  const msgs = [{ role: "user", content: "Explain in three sentences what a shopping cart page on a website is for." }];
  const inputs = tok.apply_chat_template(msgs, { add_generation_prompt: true, enable_thinking: false, return_dict: true });
  const runs = [];
  for (let i = 0; i < 4; i++) {
    const stamps = [];
    class S extends tf.BaseStreamer { put() { stamps.push(performance.now()); } end() {} }
    const t0 = performance.now();
    const out = await model.generate({ ...inputs, max_new_tokens: 64, min_new_tokens: 64, do_sample: false, streamer: new S() });
    const t1 = performance.now();
    // put() is called once for the prompt, then once per new token.
    const tokTimes = stamps.slice(1); const n = tokTimes.length;
    runs.push({ warmup: i === 0, newTokens: n, ttftMs: Math.round(tokTimes[0] - t0), tokPerSAfterFirst: +((n - 1) / ((tokTimes[n - 1] - tokTimes[0]) / 1000)).toFixed(1), totalMs: Math.round(t1 - t0) });
  }
  return runs;
}, modelId);
console.log(JSON.stringify(res, null, 1)); fs.writeFileSync(outFile, JSON.stringify({ modelId, when: new Date().toISOString(), runs: res }, null, 2)); await ctx.close();
