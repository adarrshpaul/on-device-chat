// Launch the installed Google Chrome plainly (no Playwright automation switches that block model updates) with a
// dedicated test profile, then attach over CDP. Usage: import { launchRealChrome } from "./real_chrome.mjs"
import { spawn } from "node:child_process"; import { chromium } from "playwright";
const BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export async function launchRealChrome(profile, startUrl, port = 9333) {
  const proc = spawn(BIN, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--no-first-run", "--no-default-browser-check", startUrl], { stdio: "ignore", detached: false });
  let browser; for (let i = 0; i < 60; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  if (!browser) { proc.kill(); throw new Error("could not attach to Chrome"); }
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find((p) => p.url().startsWith("http://127.0.0.1")) || ctx.pages()[0] || (await ctx.newPage());
  return { browser, ctx, page, close: async () => { try { await browser.close(); } catch { /* closed */ } proc.kill(); } };
}
