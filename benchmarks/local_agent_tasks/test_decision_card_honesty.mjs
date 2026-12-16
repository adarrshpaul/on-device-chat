// The decision card shows only what was measured. Renders the real DecisionCard in Chromium with three traces. Checks:
//   1 a finished agent run: "5 of 5 ran without an error" and "Result checked against your goal: no"
//   2 no "%", "margin", "P(true)", "Zero Hallucination", "verified" in that card
//   3 a trace with a 0.99 score and a margin but no `calibrated`: no percent, no margin chip; the score reads "score 0.99"
//   4 the same trace with calibrated=true still shows the percent (the switch works)
// Usage: node test_decision_card_honesty.mjs [vite=http://127.0.0.1:5288]   (Vite dev server of frontend/ must run there)
import { chromium } from "playwright";
const vite = process.argv[2] || "http://127.0.0.1:5288";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));
await page.goto(vite + "/bench/decisionCard/index.html", { waitUntil: "load" });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
const t = await page.evaluate(() => Object.fromEntries(["harness", "old", "calibrated"].map((id) => [id, document.getElementById(id).innerText])));
await browser.close();
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
const h = t.harness, o = t.old, c = t.calibrated;
check("1a harness card says 5 of 5 ran without an error", /5 of 5 ran without an error/.test(h), h);
check("1b harness card says the result was not checked", /Result checked against your goal:\s*no/i.test(h), h);
check("2 harness card has no %, margin, P(true), Zero Hallucination, verified", !/%|margin|P\(true\)|Zero Hallucination|verified/i.test(h), h);
check("3a old-style trace shows no percent", !/%/.test(o.replace(/\d+ ?ms/g, "")), o);
check("3b old-style trace shows no margin chip", !/margin/i.test(o), o);
check("3c old-style trace reads as a score", /score 0\.99/.test(o), o);
check("3e vote rows read as scores, not percents", !/97%|81%/.test(o) && /score 0\.97/.test(o) && /score 0\.81/.test(o), o);
check("3f ensemble header counts real votes, no consensus or agreement percent", /Ensemble of 2 models/.test(o) && /2 of 2 agreed on the pick/.test(o) && !/consensus:|% model agreement/i.test(o), o);
check("3d old-style trace shows the target fact", /Target found on the page:\s*yes, on screen/.test(o), o);
check("4 calibrated trace still shows the percent", /99%/.test(c) && /margin/i.test(c), c);
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
