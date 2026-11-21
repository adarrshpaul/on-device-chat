// Real Chrome, real Gemini Nano. Opens the fixture page, presses OUR "Turn on Smart mode" button (the user gesture and
// consent), then waits until the chip says Smart. Prints progress. Usage: node real_nano_download.mjs <profileDir> [maxMinutes]
import { launchRealChrome } from "./real_chrome.mjs";
const profile = process.argv[2]; const maxMin = Number(process.argv[3] || 45);
const c = await launchRealChrome(profile, "http://127.0.0.1:4350/shop2/index.html"); const p = c.page;
await p.waitForFunction(() => window.__widgetReady, null, { timeout: 30000 });
await p.evaluate(() => { localStorage.setItem("eo_smart_debug", "1"); window.EdgeOperator.open(); });
const chip = p.getByTestId("smart-chip"); await chip.waitFor({ timeout: 30000 });
console.log("chip before:", await chip.getAttribute("data-state"), "|", await chip.innerText());
if ((await chip.getAttribute("data-state")) === "offer") { await p.getByRole("button", { name: /Turn on Smart mode|Continue download/ }).click(); console.log("clicked the Smart mode button"); }
const t0 = Date.now(); let last = "";
while (Date.now() - t0 < maxMin * 60000) {
  const st = await chip.getAttribute("data-state").catch(() => "?"); const txt = await chip.innerText().catch(() => "?");
  const line = `${st} ${txt}`; if (line !== last) { console.log(`${Math.round((Date.now() - t0) / 1000)}s ${line}`); last = line; }
  if (st === "ready" || st === "error" || st === "unavailable") break;
  await new Promise((r) => setTimeout(r, 5000));
}
console.log("final:", await chip.getAttribute("data-state"), "after", Math.round((Date.now() - t0) / 1000), "s");
console.log("detail:", await chip.getAttribute("title"));
await c.close();
