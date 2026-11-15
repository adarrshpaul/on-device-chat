// Browser test of profiles + graph memory + export/delete (M1-M3) and the engine-missing error path (M4).
// Usage: node test_profiles_memory.mjs http://127.0.0.1:4322
import { chromium } from "playwright";
const base = process.argv[2] || "http://127.0.0.1:4322";
let pass = 0, fail = 0; const out = [];
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); out.push({ ok: !!c, m, extra }); console.log(c ? "  PASS" : "  FAIL", m, extra); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
const ready = async () => { await page.waitForFunction(() => window.__widgetReady); };
const ask = async (goal) => { await page.evaluate(() => window.EdgeOperator.open());
  const back = page.getByRole("button", { name: /Back to Chat/ }); if (await back.isVisible().catch(() => false)) await back.click();
  const b = page.getByPlaceholder(/^Ask about anything/).first(); await b.waitFor(); await b.fill(goal); await b.press("Enter"); };
const openProfiles = async () => {
  await page.evaluate(() => window.EdgeOperator.open());
  await page.locator("[data-g4-widget]").getByRole("button", { name: /more|options|menu/i }).first().click().catch(() => {});
  const item = page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" });
  if (!(await item.isVisible().catch(() => false))) { await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click(); }
  await item.click(); await page.getByTestId("profile-panel").waitFor();
};
const idbNames = () => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());
const ownedLS = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("eo_") || k.startsWith("g4_")));

// M1: memory persists across reloads and is used for a 2-hop route
await page.goto(base + "/shop/index.html"); await ready();
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.reload(); await ready();
await openProfiles();
await page.getByTestId("graph-status").filter({ hasText: /ready|unavailable/ }).waitFor({ timeout: 20000 });
const st = await page.getByTestId("graph-status").innerText(); ok(/GrafeoDB lite 0\.6\.2 \(WASM\): ready/.test(st), "M1a Grafeo engine loads in the browser", st);
await page.getByLabel("New profile name").fill("Alex"); await page.getByRole("button", { name: "Create", exact: true }).click();
await page.getByTestId("profile-panel").getByText("Created profile Alex.").waitFor();
ok(await page.getByRole("radio", { name: "Alex" }).getAttribute("aria-checked") === "true", "M1b new profile Alex is active");
await page.goto(base + "/shop/cart.html"); await ready(); await page.waitForTimeout(1800); // recorder runs after 1.2 s
await page.goto(base + "/shop/index.html"); await ready(); await page.waitForTimeout(1800);
await openProfiles(); await page.getByTestId("graph-stats").waitFor();
const stats = await page.getByTestId("graph-stats").innerText(); const pagesN = Number(stats.split(" ")[0]);
ok(pagesN >= 3, "M1c pages recorded across reloads (from links in the live DOM)", stats);
// a 2-step goal that succeeds is saved as a routine
await ask("search for buds and add the cheapest one to cart");
await page.waitForFunction(() => JSON.parse(localStorage.getItem("fx_cart") || "[]").length === 1, null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(1500);
await openProfiles();
const routineName = page.getByTestId("profile-panel").getByText("search for buds and add the cheapest one to cart", { exact: true });
ok(await routineName.waitFor({ timeout: 8000 }).then(() => true, () => false), "M1d successful 2-step goal saved as a routine in profile Alex");
// run it from the panel after clearing the cart
await page.evaluate(() => localStorage.setItem("fx_cart", "[]"));
await page.goto(base + "/shop/index.html"); await ready(); await openProfiles();
await page.getByTestId("profile-panel").getByRole("button", { name: "Run", exact: true }).first().click();
const ran = await page.waitForFunction(() => JSON.parse(localStorage.getItem("fx_cart") || "[]").some((r) => r.id === "zen-buds"), null, { timeout: 20000 }).then(() => true, () => false);
ok(ran, "M1e routine runs again from the Profiles panel (steps re-found on the live page)");

// M2: switching profile isolates memory
await page.goto(base + "/shop/index.html"); await ready(); await openProfiles();
await page.getByRole("radio", { name: "Default" }).click(); await page.waitForTimeout(800);
const defStats = await page.getByTestId("graph-stats").innerText().catch(() => "");
const defHasRoutine = await page.getByTestId("profile-panel").getByText("search for buds and add the cheapest one to cart", { exact: true }).isVisible().catch(() => false);
ok(!defHasRoutine, "M2 profile Default does not see Alex's routine", defStats);
await page.getByRole("radio", { name: "Alex" }).click(); await page.waitForTimeout(500);

// M3a: export profile contains a signed graph snapshot
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export profile" }).click()]);
const exported = JSON.parse(await (await import("node:fs")).promises.readFile(await dl.path(), "utf8"));
ok(exported.format === "edge-operator-profile" && exported.profile.name === "Alex" && exported.graph.signedSnapshotB64?.length > 100, "M3a export has profile + signed graph snapshot", `${exported.graph.signedSnapshotB64?.length} b64 chars`);
// M3b: secrets are refused in notes
await page.getByLabel(/Notes for the agent/).fill("card 4111 1111 1111 1111"); await page.getByRole("button", { name: "Save notes" }).click();
ok(await page.getByTestId("profile-panel").getByText(/Not saved/).waitFor({ timeout: 5000 }).then(() => true, () => false), "M3b card number refused in profile notes");
// M3c: delete all local data leaves no widget data, host data untouched
await page.evaluate(() => localStorage.setItem("host_app_key", "keep"));
const before = await idbNames();
await page.getByRole("button", { name: "Delete all my data on this site…" }).click();
await page.getByRole("button", { name: "Delete everything" }).click();
await page.getByTestId("profile-panel").getByText(/^Deleted \d+ databases/).waitFor({ timeout: 10000 });
await page.waitForTimeout(300);
const after = await idbNames(); const ls = await ownedLS(); const host = await page.evaluate(() => localStorage.getItem("host_app_key"));
const widgetDbs = ["gemma4_chat_sessions", "gemma4_agent_recipes", "gemma4_web_workflows", "gemma4_agent_evals", "eo_voice_dictionary_db", "eo_profiles", "eo_graph_memory"];
ok(!after.some((n) => widgetDbs.includes(n)) && ls.length === 0 && host === "keep", "M3c delete-all removes widget IndexedDB + eo_/g4_ keys, keeps host keys", `before=${JSON.stringify(before)} after=${JSON.stringify(after)} ls=${JSON.stringify(ls)}`);
const fxCart = await page.evaluate(() => localStorage.getItem("fx_cart"));
ok(fxCart !== null, "M3d site's own data (fx_cart) not touched");

// M4: engine files missing -> explicit error, no silent fallback
const p2 = await ctx.newPage();
await p2.route("**/widget/grafeo/**", (r) => r.fulfill({ status: 404, body: "missing" }));
await p2.goto(base + "/shop/index.html"); await p2.waitForFunction(() => window.__widgetReady);
await p2.evaluate(() => window.EdgeOperator.open());
await p2.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
await p2.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" }).click();
await p2.getByTestId("graph-status").filter({ hasText: /unavailable|ready/ }).waitFor({ timeout: 15000 }).catch(() => {});
const st2 = await p2.getByTestId("graph-status").innerText().catch(() => "");
ok(/unavailable/.test(st2), "M4 missing engine shows 'unavailable' with the reason", st2.slice(0, 160));
await p2.evaluate(() => { localStorage.setItem("fx_cart", "[]"); });
await p2.getByRole("button", { name: /Back to Chat/ }).click();
const b2 = p2.getByPlaceholder(/^Ask about anything/).first(); await b2.fill("go to checkout"); await b2.press("Enter"); await p2.waitForTimeout(2500);
const t2 = await p2.evaluate(() => document.querySelector("[data-g4-widget]")?.shadowRoot?.textContent || document.querySelector("[data-g4-widget]")?.textContent || "");
ok(/Graph memory unavailable/.test(t2) && p2.url().endsWith("/shop/index.html"), "M4b 'go to checkout' says graph memory is unavailable and does not pretend", "");

console.log(`${pass} passed, ${fail} failed`, errs.length ? `pageerrors: ${errs.slice(0, 3).join(" | ")}` : "");
(await import("node:fs")).writeFileSync(new URL("./results/profiles-memory.json", import.meta.url), JSON.stringify({ pass, fail, out, errs }, null, 2));
await browser.close(); process.exitCode = fail ? 1 : 0;
