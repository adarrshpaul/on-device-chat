// The planner's spoken lines, on the fixture shop (real runWebTask, real DOM, real clicks). Checks:
//   1 a task that works: plan line first, names the real target; one result line; the cart really has the item
//   2 a task that cannot work (no such button on the page): the result line starts with "I stopped"; the cart is unchanged
//   3 with no voice argument nothing is called (typed chat is unchanged)
// Usage: node test_voice_task_lines.mjs [vite=http://127.0.0.1:5288] [port=4371]   (Vite dev server of frontend/ must run)
import { chromium } from "playwright"; import { spawn } from "node:child_process"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const vite = process.argv[2] || "http://127.0.0.1:5288"; const port = Number(process.argv[3] || 4371);
const srv = spawn("node", [path.join(here, "serve.mjs"), String(port)], { stdio: "ignore" });
await new Promise((ok) => setTimeout(ok, 700));
const browser = await chromium.launch({ headless: true });
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
try {
  async function run(goal, withVoice) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 160)));
    await page.goto(`http://127.0.0.1:${port}/shop/search.html?q=headphones`, { waitUntil: "load" });
    await page.evaluate(() => localStorage.setItem("fx_cart", "[]"));
    const out = await page.evaluate(async ({ vite, goal, withVoice }) => {
      const { runWebTask } = await import(vite + "/src/lib/webTask/planner.ts");
      const events = []; const t0 = performance.now(); const at = () => Math.round(performance.now() - t0);
      const emit = (text) => events.push({ ev: "emit", text: String(text).slice(0, 90), t: at() });
      const voice = withVoice ? { plan: (l) => events.push({ ev: "plan", line: l, t: at() }), done: (l) => events.push({ ev: "done", line: l, t: at() }) } : undefined;
      const handled = await runWebTask(goal, emit, undefined, undefined, voice);
      return { handled, events, cart: JSON.parse(localStorage.getItem("fx_cart") || "[]") };
    }, { vite, goal, withVoice });
    await page.close();
    return out;
  }
  const ok = await run("add the Acme Pro Headphones to cart", true);
  const plans = ok.events.filter((e) => e.ev === "plan"), dones = ok.events.filter((e) => e.ev === "done");
  check("1a plan line once, before the first result line", plans.length === 1 && ok.events.findIndex((e) => e.ev === "plan") < ok.events.findIndex((e) => e.ev === "emit" && /^✓/.test(e.text)), JSON.stringify(ok.events));
  check("1b plan line starts with Okay and names the target", plans.length === 1 && /^Okay, /.test(plans[0].line) && /acme pro headphones/i.test(plans[0].line), plans[0]?.line);
  check("1c one result line, plain text, short", dones.length === 1 && dones[0].line.length > 0 && dones[0].line.length <= 160 && !/[✓✗*`#]/.test(dones[0].line), dones[0]?.line);
  check("1d the item is really in the cart", ok.cart.some((r) => r.id === "acme-pro-headphones"), JSON.stringify(ok.cart));
  console.log("  plan:", plans[0]?.line, "| done:", dones[0]?.line);

  const bad = await run("click the Frobnicate button", true);
  const bd = bad.events.filter((e) => e.ev === "done");
  check("2a failed task: one result line that starts with I stopped", bd.length === 1 && /^I stopped/.test(bd[0].line), JSON.stringify(bad.events));
  check("2b the cart is unchanged", bad.cart.length === 0, JSON.stringify(bad.cart));
  console.log("  done:", bd[0]?.line);

  const quiet = await run("add the Acme Pro Headphones to cart", false);
  check("3 no voice argument: no spoken lines, task still works", quiet.events.every((e) => e.ev === "emit") && quiet.cart.some((r) => r.id === "acme-pro-headphones"), JSON.stringify(quiet.events.map((e) => e.ev)));
} finally {
  await browser.close(); srv.kill();
}
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
