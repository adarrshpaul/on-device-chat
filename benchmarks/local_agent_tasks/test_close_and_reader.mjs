// "Stop listening", "I don't need you" and the background reader download, in real Chrome with the real widget and Whisper.
// Spoken clips come from macOS `say` and play into a replaced getUserMedia stream (the real microphone device is NOT tested).
// Usage: node test_close_and_reader.mjs <profileDir> voice|typed|reader|all     (dist from frontend/dist; reader downloads 489 MB once)
import { createRequire } from "node:module"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), fe = path.resolve(here, "../../frontend"); const { chromium } = createRequire(fe + "/package.json")("playwright");
const [profile, part = "all"] = process.argv.slice(2); const DIST = process.env.DIST || path.join(fe, "dist"); const clips = fs.mkdtempSync(path.join(os.tmpdir(), "close-"));
const SAY = { stop: "Stop listening to me.", need: "I don't need you anymore.", yes: "Yes please.", no: "No, keep it open.", ship: "How much does shipping cost?", bare: "Stop." };
for (const [k, t] of Object.entries(SAY)) { execFileSync("say", ["-v", "Daniel", "-o", `${clips}/${k}.aiff`, t]); execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@48000", `${clips}/${k}.aiff`, `${clips}/${k}.wav`]); }
const html = `<!doctype html><html lang=en><meta charset=utf-8><title>Plan shop</title><link rel=stylesheet href="/w/style.css"><main><h1>Plan shop</h1><h2>Pricing</h2><p>Plans cost ten dollars a month.</p><button>Compare plans</button><h2>Shipping</h2><p>Shipping costs four dollars.</p><h2>History</h2><p>The company was founded in Oslo by two sisters who repaired bicycles.</p></main><script src="/w/on-device-chat.min.js"></script></html>`;
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false, viewport: { width: 1100, height: 760 }, args: ["--autoplay-policy=no-user-gesture-required", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"] });
const p = ctx.pages()[0] || await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message.slice(0, 200)));
const hf = []; ctx.on("request", (r) => { if (/Qwen3\.5/.test(r.url())) hf.push(r.url().split("/").pop()); });
await p.route("http://localhost:4997/**", (r) => { const u = new URL(r.request().url()).pathname; if (u === "/") return r.fulfill({ contentType: "text/html", body: html });
  const f = u.startsWith("/w/") ? path.join(DIST, u.slice(3)) : u.startsWith("/c/") ? path.join(clips, u.slice(3)) : ""; if (!f || !fs.existsSync(f)) return r.fulfill({ status: 404, body: "" });
  return r.fulfill({ contentType: f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".wav") ? "audio/wav" : "application/octet-stream", body: fs.readFileSync(f) }); });
await p.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }); // the download skips robots
  localStorage.setItem("eo_natural_voice_off", "1"); localStorage.setItem("eo_smart_debug", "1"); localStorage.setItem("eo_perm:voice:mode", JSON.stringify({ decision: "always", choice: "on-device", at: 1 })); localStorage.setItem("eo_perm:model:whisper-base", JSON.stringify({ decision: "always", at: 1 }));
  window.__tracks = []; window.__spoken = []; let ac, dest; const init = () => { if (!ac) { ac = new AudioContext({ sampleRate: 48000 }); dest = ac.createMediaStreamDestination(); } };
  navigator.mediaDevices.getUserMedia = async () => { init(); await ac.resume(); const s = dest.stream.clone(); window.__tracks.push(...s.getTracks()); return s; };
  const s0 = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = (u) => { window.__spoken.push(u.text); s0(u); };
  window.__play = async (k) => { init(); const b = await ac.decodeAudioData(await (await fetch(`/c/${k}.wav`)).arrayBuffer()); const s = ac.createBufferSource(); s.buffer = b; s.connect(dest); s.start(); await new Promise((r) => { s.onended = r; }); };
});
const rows = []; const check = (name, ok, note = "") => { rows.push({ name, ok: Boolean(ok), note }); console.log(ok ? "PASS" : "FAIL", name, note); };
const w = p.locator("[data-g4-widget]"); const text = () => w.innerText(); const launcher = p.locator("[data-eo-launcher]"); const ask = w.getByTestId("close-ask"); const status = w.getByTestId("reader-status");
const live = () => p.evaluate(() => window.__tracks.filter((t) => t.readyState === "live").length); const closed = () => launcher.isVisible(); const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await p.waitForTimeout(150); } return false; };
const open = async (reader = "deny") => { await p.goto("http://localhost:4997/"); await p.evaluate((d) => { for (const k of Object.keys(localStorage)) if (/session|dismiss/.test(k)) localStorage.removeItem(k); if (d) localStorage.setItem("eo_perm:model:qwen35-reader", JSON.stringify({ decision: d, at: 1 })); else if (d === null) localStorage.removeItem("eo_perm:model:qwen35-reader"); }, reader); await p.reload(); await p.evaluate(() => { window.EdgeOperator.init({ defaultOpen: true }); window.EdgeOperator.open(); }); await p.getByPlaceholder(/^Ask about anything/).first().waitFor({ timeout: 15000 }); };
const listening = () => until(async () => (await w.getByTestId("voice-listen-label").isVisible()) && /Listening…/.test(await text()) && !(await p.evaluate(() => speechSynthesis.speaking)), 240000);
const talk = async () => { await w.getByRole("button", { name: "Start voice conversation" }).click(); return listening(); };
const type = async (t) => { const b = p.getByPlaceholder(/^Ask about anything/).first(); await b.fill(t); await b.press("Enter"); }; const say = (k) => p.evaluate((x) => window.__play(x), k);
if (part === "voice" || part === "all") {
  await open(); check("voice mode starts", await talk()); check("mic is on", (await live()) >= 1);
  await say("stop"); check("'Stop listening to me' turns the mic off at once", await until(async () => (await live()) === 0, 8000)); check("and the chat asks", await until(() => ask.isVisible(), 3000), (await text()).match(/The microphone is off[^\n]*/)?.[0]);
  await p.screenshot({ path: path.join(process.env.S || clips, "ask.png") }); await ask.getByRole("button", { name: "Close chat" }).click(); check("Close chat closes it", await until(closed, 3000));
  await open(); await talk(); await say("need"); check("'I don't need you anymore' is asked aloud", await until(() => p.evaluate(() => window.__spoken.some((s) => /close this chat/i.test(s))), 10000)); await listening(); check("mic is still on for the answer", (await live()) >= 1);
  await say("yes"); check("spoken yes closes the chat", await until(closed, 10000)); check("and the mic is off", (await live()) === 0);
  await open(); await talk(); await say("need"); await until(() => ask.isVisible(), 10000); await listening(); await say("no"); check("spoken no keeps it open and listening", (await until(async () => !(await ask.isVisible()), 10000)) && !(await closed()) && (await listening()) && (await live()) >= 1);
  await say("ship"); check("normal questions still work after that", await until(async () => /four dollars/i.test((await p.evaluate(() => window.__spoken.at(-1))) || ""), 20000), await p.evaluate(() => window.__spoken.at(-1))); await listening();
  await say("need"); await until(() => ask.isVisible(), 10000); check("no answer: mic goes off, chat stays open", (await until(async () => (await live()) === 0, 26000)) && !(await closed()) && (await ask.isVisible()));
  await open(); await talk(); await say("bare"); check("'Stop' alone still only ends voice mode", (await until(async () => (await live()) === 0, 8000)) && !(await closed()) && !(await ask.isVisible()));
  await open(); await talk(); await w.locator('button[aria-label*="Close" i]').first().click(); check("X during voice mode turns the mic off", (await until(closed, 3000)) && (await until(async () => (await live()) === 0, 3000)));
}
if (part === "typed" || part === "all") {
  await open(); await type("I dont need you"); check("typed: asks", await until(() => ask.isVisible(), 5000)); await type("yes"); check("typed yes closes", await until(closed, 3000));
  await open(); await type("close this chat"); await until(() => ask.isVisible(), 5000); await type("how much does shipping cost"); check("another question drops it and is answered", (await until(async () => /four dollars/i.test((await text()).split("shipping cost").at(-1)), 10000)) && !(await ask.isVisible()));
  await type("bye"); await until(() => ask.isVisible(), 5000); await ask.getByRole("button", { name: "Keep open" }).click(); check("Keep open keeps it", !(await closed()) && !(await ask.isVisible()));
}
if (part === "reader" || part === "all") {
  await open(null); await p.evaluate(async () => { const c = await caches.open("transformers-cache"); for (const r of await c.keys()) if (/Qwen3\.5/.test(r.url)) await c.delete(r); }); await p.waitForTimeout(1500); check("nothing downloads before a question", hf.length === 0 && !(await status.isVisible()));
  const MISS = "Which city does the founder family come from?"; await type(MISS); check("a missed question starts the download, no click", await until(async () => (await status.isVisible()) && /downloading[\s\S]*\d+%/i.test(await status.innerText()), 60000), await status.innerText().catch(() => "")); check("no consent card", !/Turn on \(/.test(await text()));
  await status.scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(process.env.S || clips, "download.png") });
  await type("how much does shipping cost"); check("the chat answers during the download", await until(async () => /four dollars/i.test((await text()).split("shipping cost").at(-1)), 10000));
  await status.getByRole("button", { name: /^Stop/ }).click(); check("Stop ends it", await until(async () => !(await status.isVisible()), 5000)); await p.waitForTimeout(500); const n = hf.length;
  await open(undefined); await type(MISS); await p.waitForTimeout(8000); check("after Stop it never starts by itself again", hf.length === n && !(await status.isVisible()));
  await open(null); await type(MISS); const t0 = Date.now(); const ok = await until(async () => (await p.evaluate(() => window.__eoReader?.().status)) === "ready", 480000); check("a full download ends ready", ok, `${Math.round((Date.now() - t0) / 1000)} s`); check("and the chat says so", await until(async () => /Ask me again/.test(await status.innerText().catch(() => "")), 5000));
  await type("Where was the company founded?"); await p.waitForTimeout(6000); check("answer after that", /Oslo/.test((await text()).split("company founded?").at(-1)));
  await open(null); await p.evaluate(() => Object.defineProperty(navigator, "deviceMemory", { get: () => 4 })); const m = hf.length; await type(MISS); await p.waitForTimeout(8000); check("4 GB device: no download, no notice", hf.length === m && !(await status.isVisible()));
}
check("no page errors", errs.length === 0, errs[0] || ""); const bad = rows.filter((r) => !r.ok).length; console.log(`${rows.length - bad}/${rows.length}`);
fs.writeFileSync(path.join(here, `results/close-and-reader-${part}.json`), JSON.stringify({ when: new Date().toISOString(), rows }, null, 1)); await Promise.race([ctx.close(), new Promise((r) => setTimeout(r, 4000))]); process.exit(bad ? 1 : 0);
