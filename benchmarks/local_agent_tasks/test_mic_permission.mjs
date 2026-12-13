// Voice mode when the microphone does not start: the voice bar explains why and offers a fix (micPermission.ts).
// Listen mode "Browser speech" (no model download). SpeechRecognition is replaced by a stub that does nothing.
// M1-M5 replace getUserMedia and permissions.query("microphone") in the page, so each state is exact:
//   M1 blocked ("denied"): steps for this browser, "Try again", "Type instead"
//   M2 the user allows it in site settings (permission "change" event): voice mode listens again by itself
//   M3 "prompt" state, the prompt was closed: "Allow microphone" asks again; allowing it starts listening
//   M4 "prompt" state, but the browser refuses at once (no prompt shown): the steps appear
//   M5 "Type instead" closes voice mode
//   M1d the permission button while still blocked says so; M1e Chrome shows the settings address to copy
// M6 uses Chromium's own stored "denied" decision (CDP Browser.setPermission), no replaced functions. Headless
// Chromium has no audio capture and reports NotSupportedError there; the classifier reads the stored decision.
// The browser's own permission prompt cannot be clicked from a test; M3 simulates the user's answer.
// Usage: node test_mic_permission.mjs [profileDir]
import { chromium } from "playwright"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const DIST = path.resolve(here, "../../frontend/dist"); const FX = path.join(here, "fixtures");
const profileDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "eo-mic-"));
fs.rmSync(profileDir, { recursive: true, force: true });
const BASE = "http://localhost:5199";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
let pass = 0, fail = 0;
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); console.log(c ? "  PASS" : "  FAIL", m, extra); };

const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, viewport: { width: 1280, height: 900 } });
await ctx.route(BASE + "/**", (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const file = u.startsWith("/widget/") ? path.join(DIST, u.slice(8)) : path.join(FX, u.endsWith("/") ? u + "index.html" : u);
  if (!fs.existsSync(file) || !(file.startsWith(DIST) || file.startsWith(FX))) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: types[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
});
// SpeechRecognition stub for every page (headless Chromium has no speech service).
await ctx.addInitScript(() => {
  class FakeRec { start() {} stop() {} abort() {} }
  window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;
});
const errs = [];

/** Page with replaced getUserMedia and permissions.query. __mic = { state, allow, delay }. */
async function mockedPage(mic) {
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.addInitScript((m) => {
    window.__mic = m; window.__gum = 0;
    const status = new EventTarget(); Object.defineProperty(status, "state", { get: () => window.__mic.state });
    status.onchange = null; window.__permStatus = status;
    const q = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (d) => (d?.name === "microphone" ? Promise.resolve(status) : q(d));
    navigator.mediaDevices.getUserMedia = async () => {
      window.__gum++;
      if (window.__mic.delay) await new Promise((r) => setTimeout(r, window.__mic.delay));
      if (!window.__mic.allow) throw new DOMException("Permission denied", "NotAllowedError");
      const ac = new AudioContext(); return ac.createMediaStreamDestination().stream;
    };
  }, mic);
  return p;
}
async function startVoice(p) {
  await p.goto(BASE + "/shop/index.html");
  await p.evaluate(() => { localStorage.setItem("eo_perm_migrated", "1"); localStorage.removeItem("eo_perm:voice:mode"); });
  await p.reload(); await p.waitForFunction(() => window.__widgetReady, null, { timeout: 30000 });
  await p.evaluate(() => window.EdgeOperator.open());
  const w = p.locator("[data-g4-widget]");
  await w.getByRole("button", { name: "Start voice conversation" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.getByRole("radio", { name: /Browser speech/ }).click();
  await dlg.getByRole("button", { name: "Start" }).click();
  return w;
}
const listening = (w) => w.getByText(/Listening/).first().waitFor({ timeout: 5000 }).then(() => true, () => false);

// M1 + M2: blocked, then allowed in site settings
{
  const p = await mockedPage({ state: "denied", allow: false });
  const w = await startVoice(p);
  const help = w.getByTestId("mic-help");
  await help.waitFor({ timeout: 5000 });
  const t = await help.innerText();
  ok(/blocked for this site/.test(t) && /cannot ask\s+again/.test(t), "M1a blocked: says it is blocked and that a page cannot ask again");
  ok((await w.getByTestId("mic-steps").locator("li").count()) === 2 && /site settings icon/.test(t), "M1b blocked: shows the steps for this browser");
  ok(await help.getByRole("button", { name: /Ask for microphone permission/ }).isVisible() && await help.getByRole("button", { name: "Type instead" }).isVisible(), "M1c blocked: the permission button and Type instead");
  // Pressing the permission button while still blocked must show that the browser refused (it used to look like nothing happened).
  await help.getByRole("button", { name: /Ask for microphone permission/ }).click();
  ok(await w.getByTestId("mic-still-blocked").waitFor({ timeout: 3000 }).then(() => true, () => false), "M1d Try again while blocked: says 'Still blocked'");
  const addr = await w.getByTestId("mic-settings-address").innerText().catch(() => "");
  ok(/^chrome:\/\/settings\/content\/siteDetails\?site=http/.test(addr), "M1e Chrome: shows the site settings address to copy", addr);
  await p.evaluate(() => { window.__mic.state = "granted"; window.__mic.allow = true; window.__permStatus.dispatchEvent(new Event("change")); });
  ok(await listening(w) && !(await help.isVisible().catch(() => false)), "M2 allowed in site settings: voice mode listens again by itself", `getUserMedia calls: ${await p.evaluate(() => window.__gum)}`);
  await p.close();
}
// M3: prompt closed, then allowed
{
  const p = await mockedPage({ state: "prompt", allow: false, delay: 700 });
  const w = await startVoice(p);
  const help = w.getByTestId("mic-help"); await help.waitFor({ timeout: 8000 });
  const btn = help.getByRole("button", { name: /Ask for microphone permission/ });
  ok(await btn.isVisible() && !(await w.getByTestId("mic-steps").isVisible().catch(() => false)), "M3a prompt closed: 'Ask for microphone permission', no settings steps");
  await p.evaluate(() => { window.__mic.allow = true; window.__mic.state = "granted"; });
  const before = await p.evaluate(() => window.__gum);
  await btn.click();
  ok(await listening(w) && (await p.evaluate(() => window.__gum)) === before + 1, "M3b 'Ask for microphone permission' asks the browser again and listens after Allow");
  await p.close();
}
// M4 + M5: prompt state but refused at once
{
  const p = await mockedPage({ state: "prompt", allow: false, delay: 0 });
  const w = await startVoice(p);
  const help = w.getByTestId("mic-help"); await help.waitFor({ timeout: 5000 });
  await help.getByRole("button", { name: /Ask for microphone permission/ }).click();
  await w.getByTestId("mic-steps").waitFor({ timeout: 3000 }).catch(() => {});
  ok(/did not show a prompt/.test(await help.innerText().catch(() => "")), "M4 refused without a prompt: the settings steps appear");
  await help.getByRole("button", { name: "Type instead" }).click();
  ok(await w.getByPlaceholder(/^Ask about anything/).first().isVisible({ timeout: 3000 }).catch(() => false) && !(await help.isVisible().catch(() => false)), "M5 'Type instead' closes voice mode");
  await p.close();
}
// M6: Chromium's own stored "denied" decision
{
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "/shop/index.html");
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Browser.setPermission", { permission: { name: "microphone" }, setting: "denied", origin: BASE });
  const w = await startVoice(p);
  const help = w.getByTestId("mic-help"); const shown = await help.waitFor({ timeout: 8000 }).then(() => true, () => false);
  ok(shown && /blocked for this site/.test(await help.innerText()), "M6 real denied decision: classified as blocked, steps shown");
  await p.close();
}
ok(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
await ctx.close();
console.log(`mic permission: ${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
