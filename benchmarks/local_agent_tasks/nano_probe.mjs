// Read-only probe in a PERSISTENT test profile: polls LanguageModel.availability(). Downloads nothing.
// Usage: node nano_probe.mjs <profileDir> [seconds]
import { launchRealChrome } from "./real_chrome.mjs";
const profile = process.argv[2]; const secs = Number(process.argv[3] || 120);
const c = await launchRealChrome(profile, "http://127.0.0.1:4350/shop2/index.html");
const p = c.page; await p.waitForLoadState("commit").catch(() => {});
const t0 = Date.now(); let last = "";
while (Date.now() - t0 < secs * 1000) {
  const r = await p.evaluate(async () => (typeof LanguageModel === "undefined" ? "no-api" : await LanguageModel.availability().catch((e) => "err " + e.message))).catch((e) => "eval-failed " + e.message.slice(0, 40));
  if (r !== last) { console.log(`${Math.round((Date.now() - t0) / 1000)}s availability: ${r}`); last = r; }
  if (r === "downloadable" || r === "available") break;
  await new Promise((r) => setTimeout(r, 5000));
}
console.log("final:", last, "| UA:", await p.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]).catch(() => "?"));
await c.close();
