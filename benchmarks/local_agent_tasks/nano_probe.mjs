// Read-only probe: does this Chrome have the Prompt API and is the model present? Downloads nothing.
import { chromium } from "playwright";
import os from "node:os"; import path from "node:path"; import fs from "node:fs";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-probe-"));
const ctx = await chromium.launchPersistentContext(dir, { channel: "chrome", headless: false, args: ["--no-first-run"] });
const p = ctx.pages()[0] || (await ctx.newPage());
await p.goto("http://127.0.0.1:4350/shop2/index.html", { waitUntil: "commit", timeout: 20000 });
const r = await p.evaluate(async () => ({ ua: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0], secure: isSecureContext, hasLM: typeof LanguageModel !== "undefined", av: typeof LanguageModel !== "undefined" ? await LanguageModel.availability().catch((e) => "err " + e.message) : null }));
console.log(JSON.stringify(r));
await ctx.close();
