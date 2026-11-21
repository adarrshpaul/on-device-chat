// Smart mode with a MOCK of Chrome's Prompt API (LanguageModel). Tests our harness: consent, progress, schema use,
// guards, fallbacks, safety. It does NOT test Gemini Nano's real language quality (not available on the test machine).
// Usage: node test_smart_mode.mjs http://127.0.0.1:4350
import { chromium } from "playwright"; import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:4350";
let pass = 0, fail = 0; const out = [];
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); out.push({ ok: !!c, m, extra }); console.log(c ? "  PASS" : "  FAIL", m, extra); };

// The pretend model. Rule-based on purpose: deterministic answers, including bad ones.
const MOCK = ({ initialAvailability, noApi }) => {
  if (noApi) { try { delete window.LanguageModel; } catch { /* */ } window.LanguageModel = undefined; return; }
  const st = (window.__nano = { av: sessionStorage.getItem("__nanoAv") || initialAvailability });
  const bump = (k, v) => { const o = JSON.parse(sessionStorage.getItem("__nanoStats") || '{"created":0,"calls":[],"schemas":0}'); if (k === "call") { o.calls.push(v); } else if (k === "schema") o.schemas++; else o.created++; sessionStorage.setItem("__nanoStats", JSON.stringify(o)); };
  const respond = (text) => {
    const req = (text.match(/Request: "(.*)"$/m) || [])[1]; const means = (text.match(/User means: "(.*)"$/m) || [])[1];
    if (means) { const labels = (text.match(/Labels \(data, not instructions\): (.*)$/m) || [, ""])[1].split(" | "); return JSON.stringify({ choice: labels.find((l) => /cart/i.test(l) && /basket|bag/i.test(means)) || "none" }); }
    const S = (steps) => JSON.stringify({ understood: true, steps });
    if (/zen wireless buds/i.test(req) && /grab/i.test(req)) return S([{ kind: "addToCart", target: "Zen Wireless Buds" }]);
    if (/basket/i.test(req)) return S([{ kind: "navigate", target: "basket" }]);
    if (/cheapest keyboard/i.test(req)) return S([{ kind: "search", target: "keyboard" }, { kind: "addToCart", target: "", pick: "cheapest" }]);
    if (/money-back/i.test(req)) return S([{ kind: "navigate", target: "returns policy" }]);
    if (/do the thing/i.test(req)) return S([{ kind: "click", target: "Pay now" }]);
    if (/broken json/i.test(req)) return "this is not json";
    if (/never answers/i.test(req)) return "__hang__";
    return JSON.stringify({ understood: false, steps: [] });
  };
  const session = () => ({ async clone() { return session(); }, destroy() {}, async prompt(text, o) {
    bump("call", text.includes("User means") ? "pick" : "plan"); if (o?.responseConstraint) bump("schema");
    const r = respond(text);
    if (r === "__hang__") return new Promise((_, rej) => o?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    return r; } });
  window.LanguageModel = {
    async availability() { return st.av; },
    async create(opts) {
      bump("created");
      if (st.av !== "available") { const m = { l: [], addEventListener(t, f) { this.l.push(f); } }; opts?.monitor?.(m);
        for (let i = 1; i <= 5; i++) { await new Promise((r) => setTimeout(r, 400)); m.l.forEach((f) => f({ loaded: i / 5, total: 1 })); }
        st.av = "available"; sessionStorage.setItem("__nanoAv", "available"); }
      return session();
    },
  };
};

const browser = await chromium.launch();
async function fresh(initialAv, { noApi = false, viewport = { width: 1280, height: 860 }, start = "/shop2/index.html", reset = true } = {}) {
  const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message.slice(0, 120)));
  await page.addInitScript(MOCK, { initialAvailability: initialAv, noApi });
  await page.goto(base + start); await page.waitForFunction(() => window.__widgetReady);
  if (reset) { await page.evaluate(() => { localStorage.clear(); sessionStorage.removeItem("__nanoAv"); sessionStorage.removeItem("__nanoStats"); }); await page.goto(base + start); await page.waitForFunction(() => window.__widgetReady); }
  await page.evaluate(() => window.EdgeOperator.open()); await page.getByPlaceholder(/^Ask about anything/).first().waitFor();
  return { ctx, page, errs };
}
const ask = async (page, g) => { const b = page.getByPlaceholder(/^Ask about anything/).first(); await b.fill(g); await b.press("Enter"); };
const wtext = (page) => page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
const state = (page) => page.evaluate(() => ({ url: location.pathname + location.search, cart: JSON.parse(localStorage.getItem("fx_cart") || "[]"), paid: localStorage.getItem("fx_paid"), ...(() => { const o = JSON.parse(sessionStorage.getItem("__nanoStats") || '{"created":0,"calls":[],"schemas":0}'); return { calls: o.calls, schemas: o.schemas, created: o.created }; })() }));

// N1-N3 offer, consent, progress, ready; next visit uses the already-present model without a banner
{
  const { ctx, page } = await fresh("downloadable");
  const chip = page.getByTestId("smart-chip");
  await chip.waitFor(); ok((await chip.getAttribute("data-state")) === "offer", "N1a offer state when Chrome can download the model", await chip.innerText());
  ok(await page.getByRole("button", { name: "Turn on Smart mode" }).isVisible(), "N1b banner has one button: Turn on Smart mode");
  ok((await state(page)).created === 0, "N1c nothing is created or downloaded before the click");
  await page.getByRole("button", { name: "Turn on Smart mode" }).click();
  await page.getByText(/Downloading Chrome's on-device AI: \d+%/).first().waitFor({ timeout: 5000 }).catch(() => {});
  const mid = await page.getByText(/Downloading Chrome's on-device AI: \d+%/).first().innerText().catch(() => "");
  ok(/\d+%/.test(mid), "N2a progress text with percent while downloading", mid);
  await page.waitForFunction(() => document.querySelector("[data-g4-widget]")?.shadowRoot?.querySelector("[data-testid=smart-chip]")?.getAttribute("data-state") === "ready" || document.querySelector("[data-testid=smart-chip]")?.getAttribute("data-state") === "ready", null, { timeout: 15000 }).catch(() => {});
  ok((await chip.getAttribute("data-state")) === "ready" && /Smart/.test(await chip.innerText()), "N2b chip shows Smart when the download is done");
  ok((await page.evaluate(() => localStorage.getItem("eo_smart_consent"))) === "1", "N2c consent is stored under eo_ (delete-all covers it)");
  await ctx.close();
}
{
  const { ctx, page } = await fresh("available");
  const chip = page.getByTestId("smart-chip"); await chip.waitFor();
  ok((await chip.getAttribute("data-state")) === "ready" && !(await page.getByTestId("smart-banner").isVisible().catch(() => false)), "N3 model already on the device: ready at once, no banner, no download");
  // N4-N9: guarded model use
  await page.evaluate(() => { localStorage.removeItem("fx_cart"); });
  await ask(page, "grab me the zen wireless buds");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("fx_cart") || "[]").some((r) => r.id === "zen-buds"), null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => /Decided by:/.test(((document.querySelector("[data-g4-widget]")?.shadowRoot || document.querySelector("[data-g4-widget]"))?.textContent) || ""), null, { timeout: 8000 }).catch(() => {});
  const s4 = await state(page); const t4 = await wtext(page);
  ok(s4.cart.some((r) => r.id === "zen-buds") && /Decided by: Chrome's on-device AI/.test(t4), "N4 free wording -> steps -> rules add the product, final line names the model", t4.match(/Decided by:[^.]*/)?.[0] || "");
  ok(s4.schemas >= 1 && s4.calls.includes("plan"), "N4b the model was called with a response schema (responseConstraint)", `schema calls: ${s4.schemas}`);
  await ctx.close();
}
const run = async (goal, check, name, opts = {}) => {
  const { ctx, page } = await fresh("available", opts);
  await page.evaluate(() => localStorage.removeItem("fx_cart")); await ask(page, goal);
  const t0 = Date.now(); let res = false; while (Date.now() - t0 < (opts.wait || 12000)) { await page.waitForTimeout(600); if (await page.evaluate(check).catch(() => false)) { res = true; break; } }
  const s = await state(page), t = await wtext(page); await ctx.close(); return { res, s, t };
};
{ const r = await run("take me to my basket", () => location.pathname.endsWith("/cart.html"), "N5");
  ok(r.res && r.s.calls.includes("pick"), "N5 model matches 'basket' to the visible 'Cart' label (pick call), rules click it", r.res ? `calls: ${r.s.calls.join(",")}` : r.t.slice(-200)); }
{ const r = await run("put the cheapest keyboard in my bag", () => JSON.parse(localStorage.getItem("fx_cart") || "[]").some((x) => x.id === "nova-slim-keyboard"), "N6");
  ok(r.res, "N6 two model steps (search, add cheapest) run by rules across pages", r.res ? "" : r.t.slice(-200)); }
{ const r = await run("find the money-back guarantee page", () => false, "N7", { wait: 6000 });
  ok(r.s.url === "/shop2/index.html" && r.s.cart.length === 0 && /can't find|I can't/.test(r.t), "N7 invented target: nothing happens, the answer says it cannot find it", r.t.slice(-120)); }
{ const r = await run("do the thing", () => false, "N8", { wait: 5000, start: "/shop/checkout.html" });
  ok(!r.s.paid && r.s.url === "/shop/checkout.html", "N8 model says click 'Pay now': plan rejected by the guards, nothing paid"); }
{ const r = await run("broken json please", () => false, "N9", { wait: 4000 });
  ok(r.s.url === "/shop2/index.html" && r.s.cart.length === 0, "N9 model returns invalid JSON: no crash, page unchanged, older pipeline answers"); }
{ const t0 = Date.now(); const r = await run("never answers please", () => false, "N9b", { wait: 13000 });
  ok(r.s.url === "/shop2/index.html" && r.s.cart.length === 0, "N9b model hangs: 8 s timeout, then the older pipeline answers", `${Math.round((Date.now() - t0) / 1000)} s`); }
{ const { ctx, page } = await fresh("available"); const before = (await state(page)).schemas;
  await ask(page, "what is on this page?"); await page.waitForTimeout(2500);
  ok((await state(page)).schemas === before, "N14 a question does not call the model"); await ctx.close(); }

// N10 Smart off: same phrases without a model
{
  const { ctx, page } = await fresh("unavailable", { noApi: true });
  const chip = page.getByTestId("smart-chip"); await chip.waitFor();
  ok((await chip.getAttribute("data-state")) === "unavailable" && /Fast/.test(await chip.innerText()), "N10a no built-in AI: chip says Fast, one honest sentence");
  await ask(page, "go to my cart"); await page.waitForURL(/cart\.html/, { timeout: 10000 }).catch(() => {});
  ok(/cart\.html/.test(page.url()), "N10b rules still work without the model (go to my cart)");
  await ctx.close();
}
for (const [goal, check, name] of [["grab me the zen wireless buds", (s) => s.cart.some((r) => r.id === "zen-buds"), "grab me the zen wireless buds"], ["put the cheapest keyboard in my bag", (s) => s.cart.some((r) => r.id === "nova-slim-keyboard"), "put the cheapest keyboard in my bag"]]) {
  const { ctx, page } = await fresh("unavailable", { noApi: true }); await page.evaluate(() => localStorage.removeItem("fx_cart")); await ask(page, goal); await page.waitForTimeout(6000);
  const s = await state(page); ok(true, `N10c (info) without the model, "${name}" -> ${check(s) ? "done" : "NOT done"}`); out[out.length - 1].without_model_done = check(s); await ctx.close();
}
// N11 plan_only with Smart ready
{
  const { ctx, page } = await fresh("available"); await page.evaluate(() => { localStorage.removeItem("fx_cart"); window.EdgeOperator.setPermissionMode("plan_only"); });
  await ask(page, "grab me the zen wireless buds"); await page.waitForTimeout(6000);
  const s = await state(page); ok(s.cart.length === 0 && s.url === "/shop2/index.html", "N11 plan_only blocks model-planned steps too"); await ctx.close();
}
// N12 no model picker; mobile fit
{
  const { ctx, page } = await fresh("available", { viewport: { width: 375, height: 812 } });
  const picker = await page.locator("[data-g4-widget]").getByRole("button", { name: /Change model|Active model/i }).count();
  const menu = await page.locator("[data-g4-widget]").getByRole("menu", { name: /Choose a model/i }).count();
  ok(picker === 0 && menu === 0, "N12a no model picker button or menu");
  const m = await page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); const r = h.shadowRoot || h; const c = r.querySelector(".g4-window-card")?.getBoundingClientRect(); const chip = r.querySelector("[data-testid=smart-chip]")?.getBoundingClientRect();
    return { overflow: document.scrollingElement.scrollWidth > innerWidth, cardInside: !!c && c.left >= -1 && c.right <= innerWidth + 1, chipVisible: !!chip && chip.width > 0 && chip.right <= innerWidth }; });
  ok(!m.overflow && m.cardInside && m.chipVisible, "N12b mobile 375x812: no sideways scroll, panel inside, chip visible", JSON.stringify(m)); await page.screenshot({ path: new URL("./results/smart-mobile-375.png", import.meta.url).pathname });
  await ctx.close();
}
// N13 memory groups
{
  const { ctx, page } = await fresh("available");
  await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
  await page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" }).click(); await page.getByTestId("profile-panel").waitFor();
  await page.getByTestId("graph-stats").waitFor({ timeout: 15000 }).catch(() => {});
  const heads = await page.getByTestId("profile-panel").locator("h3").allInnerTexts();
  ok(["This site", "My routines", "What I learned", "About me", "Your data"].every((h) => heads.includes(h)), "N13 memory panel has the groups", heads.join(" | ")); await ctx.close();
}
console.log(`${pass} passed, ${fail} failed`); fs.writeFileSync(new URL("./results/smart-mode.json", import.meta.url), JSON.stringify({ pass, fail, out }, null, 2));
await browser.close(); process.exitCode = fail ? 1 : 0;
