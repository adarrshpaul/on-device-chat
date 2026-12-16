// Short social messages in the real widget (fixture shop): a short reply, no agent loop, no page action. Checks, per phrase:
//   1 the reply is the short social reply (not the agent card, not "Agent Harness", not "the user")
//   2 no click event fired on the page, the URL and scroll did not change, the cart did not change
//   3 the reply came in under 3 s (no 70 s agent run)
// Then: "um click the Frobnicate button" is NOT social (goes to the planner and says it cannot find it).
// Usage: node test_social_messages.mjs <base>      (needs the built widget: serve.mjs <port> ../../frontend/dist)
import { chromium } from "playwright";
const base = process.argv[2] || "http://127.0.0.1:4322";
const cases = [
  ["Ah, hello.", /Hello! Tell me what you would like to do/],
  ["um hi", /Hello! Tell me what you would like to do/],
  ["Oh, hey there!", /Hello! Tell me what you would like to do/],
  ["okay thanks", /You're welcome/],
  ["um, how are you", /I'm running fine/],
  ["ah, who are you?", /I'm the assistant on this page/],
  ["okay", /Okay\. Tell me what you would like me to do/],
];
const browser = await chromium.launch();
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
// Text the widget shows after the last copy of the user's phrase. (The panel text gets shorter after a send, so a length slice does not work.)
const afterPhrase = async (p, phrase) => { const t = await widgetText(p); const i = t.lastIndexOf(phrase); return i < 0 ? "" : t.slice(i + phrase.length); };
const widgetText = (p) => p.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
async function open(path) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 160)));
  await p.goto(base + path); await p.waitForFunction(() => window.__widgetReady);
  await p.evaluate(() => { localStorage.setItem("fx_cart", "[]"); window.__clickEvents = 0; // Count only clicks on the page. The widget's own "Send message" button also gets a click when Enter submits.
    document.addEventListener("click", (e) => { if (!e.composedPath().some((n) => n.hasAttribute?.("data-g4-widget"))) window.__clickEvents++; }, true); window.EdgeOperator.open(); });
  const box = p.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor();
  return { ctx, p, box };
}
for (const [phrase, want] of cases) {
  const { ctx, p, box } = await open("/shop/search.html?q=headphones");
  const before = await p.evaluate(() => ({ y: Math.round(scrollY), url: location.pathname + location.search, cart: localStorage.getItem("fx_cart") }));
  const start = Date.now();
  await box.fill(phrase); await box.press("Enter");
  let txt = ""; for (let i = 0; i < 30; i++) { await p.waitForTimeout(100); txt = await afterPhrase(p, phrase); if (want.test(txt)) break; }
  const ms = Date.now() - start;
  await p.waitForTimeout(600);
  const after = await p.evaluate(() => ({ y: Math.round(scrollY), url: location.pathname + location.search, cart: localStorage.getItem("fx_cart"), clicks: window.__clickEvents }));
  check(`reply: ${phrase}`, want.test(txt), txt.slice(0, 160));
  check(`no agent card / third person: ${phrase}`, !/Agent Harness|Agent Execution|ReAct|Zero Hallucination|the user/i.test(txt), txt.slice(0, 160));
  check(`no page action: ${phrase}`, after.clicks === 0 && after.url === before.url && after.y === before.y && after.cart === before.cart, JSON.stringify({ before, after }));
  check(`fast (<3 s): ${phrase}`, ms < 3000, `${ms} ms`);
  await ctx.close();
}
// Not social: a request that starts with a filler still goes to the planner.
{
  const { ctx, p, box } = await open("/shop/search.html?q=headphones");
  await box.fill("um, click the Frobnicate button"); await box.press("Enter"); await p.waitForTimeout(3500);
  const txt = await afterPhrase(p, "um, click the Frobnicate button");
  check("request with a filler goes to the planner, which says it cannot find the button", /Frobnicate/.test(txt) && /Decided by: Rule planner/.test(txt) && !/Hello! Tell me/.test(txt), txt.slice(0, 260));
  await ctx.close();
}
await browser.close();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
