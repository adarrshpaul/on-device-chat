// "What is this website?" answer, routine de-duplication and the "New message" chip, on the live portfolio.
// Arm "live" = widget deployed now; arm "new" = frontend/dist swapped in with a Playwright route. Repo NOT modified.
// Usage: node test_site_overview.mjs [base] [arms]   e.g. node test_site_overview.mjs https://paulcreates.online live,new
import { chromium, devices } from "playwright"; import fs from "node:fs"; import path from "node:path";
const [base = "https://paulcreates.online", armList = "live,new"] = process.argv.slice(2);
const dist = path.resolve("../../frontend/dist"); const types = { ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const browser = await chromium.launch(); const rows = [];
const W = (page) => page.locator("[data-g4-widget]");
const text = (page) => page.evaluate(() => { const h = document.querySelector("[data-g4-widget]"); return ((h?.shadowRoot || h)?.textContent || "").replace(/\s+/g, " "); });
for (const arm of armList.split(",")) for (const [vp, opts] of [["desktop", { viewport: { width: 1280, height: 860 } }], ["mobile", { ...devices["iPhone 13"] }]]) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  if (arm === "new") await page.route("**/assets/on-device-chat/0.5.0/**", async (r) => {
    const rel = new URL(r.request().url()).pathname.split("/assets/on-device-chat/0.5.0/")[1]; const f = path.join(dist, rel);
    if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
    return r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": types[path.extname(f)] || "application/octet-stream" } });
  });
  const open = async () => {
    await page.goto(base + "/", { waitUntil: "load" });
    const t = page.getByRole("button", { name: "Try it here" }).or(page.getByRole("link", { name: "Try it here" })).first();
    await t.scrollIntoViewIfNeeded(); await t.click(); const box = page.getByPlaceholder(/^Ask about anything/).first(); await box.waitFor({ timeout: 20000 });
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(1500); return box;
  };
  const r = { arm, vp };
  try {
    // 1. Seed 3 saved copies of one routine (as older versions left them), then reload.
    await open();
    await page.evaluate(() => new Promise((res) => { const q = indexedDB.open("gemma4_web_workflows"); q.onsuccess = () => { const db = q.result; const tx = db.transaction("workflows", "readwrite");
      for (const i of [1, 2, 3]) tx.objectStore("workflows").put({ id: `wf_seed_${i}`, name: "✉️ Quick Contact & Connect", description: "seed", siteOrigin: location.hostname.replace(/^www\./, ""), steps: [{ title: "Open email" }], executionCount: 0, createdAt: Date.now() });
      tx.oncomplete = () => res(1); tx.onerror = () => res(0); }; q.onerror = () => res(0); }));
    let box = await open();
    // 2. The question from the screenshot.
    await box.fill("What is this website and what can I do here?"); await box.press("Enter"); await page.waitForTimeout(3000);
    const t1 = await text(page); const i = t1.lastIndexOf("What is this website and what can I do here?");
    r.answer = t1.slice(i + 44, i + 44 + 520).split("Routines on this page")[0];
    // The routines bar shows once the chat has a message: count it and the seeded name in it.
    const m = t1.match(/Routines on this page\s*(\d+)/); r.routines = m ? +m[1] : null;
    const j = t1.indexOf("Routines on this page"); r.bar = j < 0 ? "(no routines bar)" : t1.slice(j, j + 400).split("paulcreates.online")[0];
    r.quickContactInBar = (r.bar.match(/Quick Contact & Connect/g) || []).length;
    // 3. Chip: scroll the message list up, send another message, read where the chip is.
    const list = W(page).locator(".g4-messages-container");
    for (const q of ["what's on my screen?", "what is this page?"]) { await box.fill(q); await box.press("Enter"); await page.waitForTimeout(1500); }
    await list.evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); }); await page.waitForTimeout(400);
    await box.fill("what's on my screen?"); await box.press("Enter"); await page.waitForTimeout(1500);
    const chip = W(page).getByRole("button", { name: "Scroll to new messages" });
    if (await chip.isVisible().catch(() => false)) {
      const c = await chip.boundingBox(); const l = await list.boundingBox(); const chips = await W(page).getByText(/paulcreates\.online$/).first().boundingBox().catch(() => null);
      r.chip = { inList: c.y >= l.y && c.y + c.height <= l.y + l.height + 1, overSiteChip: !!chips && !(c.y + c.height <= chips.y || c.y >= chips.y + chips.height) };
    } else r.chip = "not shown";
    await page.screenshot({ path: `results/site-overview-${arm}-${vp}.png` });
  } catch (e) { r.error = e.message.slice(0, 160); }
  rows.push(r); console.log(JSON.stringify(r)); await ctx.close();
}
fs.writeFileSync("results/site-overview.json", JSON.stringify(rows, null, 2)); await browser.close();
