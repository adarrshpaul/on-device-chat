// The agent loop never clicks, types or opens anything for a message that is not a request. It asks first.
// Real AgentHarness in Chromium with a stub model that always answers "click #target". Checks:
//   1 "Ah, hello." (no action verb): no click; result has an offer and a question "Do you want me to ..."
//   2 the final text talks to the user ("your message"), not about "the user"
//   3 "click the blue button" (an action verb): the click happens
//   4 the offer can be carried out by executeTool (what a spoken or typed "yes" does) and then the click happens
// Usage: node test_harness_no_click_without_request.mjs [vite=http://127.0.0.1:5288]   (Vite dev server of frontend/ must run)
import { chromium } from "playwright";
const vite = process.argv[2] || "http://127.0.0.1:5288";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));
await page.goto(vite + "/", { waitUntil: "load" });
const r = await page.evaluate(async () => {
  const { AgentHarness } = await import("/src/lib/agentHarness.ts");
  document.body.insertAdjacentHTML("beforeend", '<button id="target" onclick="window.__clicks=(window.__clicks||0)+1">Blue button</button>');
  const stub = async () => JSON.stringify({ tool: "click", args: { selector: "#target" } });
  const out = {};
  window.__clicks = 0;
  const h1 = new AgentHarness({ maxSteps: 3 });
  const a = await h1.runLoop("Ah, hello.", stub);
  out.hello = { final: a.final, offer: a.offer ?? null, clicks: window.__clicks };
  // A "yes": the caller runs the offered action. That is what useChat does.
  const obs = a.offer ? await h1.executeTool(a.offer.tool, a.offer.args) : "";
  out.afterYes = { clicks: window.__clicks, obs: String(obs).slice(0, 120) };
  window.__clicks = 0;
  const h2 = new AgentHarness({ maxSteps: 3 });
  const b = await h2.runLoop("click the blue button", stub);
  out.request = { final: String(b.final).slice(0, 120), offer: b.offer ?? null, clicks: window.__clicks };
  return out;
});
await browser.close();
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
check("1a no click for 'Ah, hello.'", r.hello.clicks === 0, JSON.stringify(r.hello));
check("1b the result carries an offer and asks", !!r.hello.offer && /Do you want me to/.test(r.hello.final), JSON.stringify(r.hello));
check("2 the question talks to the user", /your message/.test(r.hello.final) && !/the user/i.test(r.hello.final), r.hello.final);
check("3 'click the blue button' does click", r.request.clicks >= 1 && !r.request.offer, JSON.stringify(r.request));
check("4 the offered action runs after a yes", r.afterYes.clicks === 1, JSON.stringify(r.afterYes));
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
