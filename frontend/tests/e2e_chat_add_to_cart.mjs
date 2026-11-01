/**
 * Golden-path E2E: a chat goal must change the page.
 *
 * Types "Add the Mechanical Keyboard to cart twice" into the widget and asserts the demo cart count
 * rises by exactly 2. Run against the demo page (dev server or live):
 *
 *   node tests/e2e_chat_add_to_cart.mjs http://localhost:5199/            # keyword fallback only
 *   node tests/e2e_chat_add_to_cart.mjs http://localhost:5199/ --model    # enable Liquid LFM2.5-1.2B first
 *
 * --model downloads ~760 MB on first run and needs WebGPU, so Chromium is started with
 * --enable-unsafe-webgpu; the browser profile in .e2e-profile/ keeps the model cached between runs.
 */
import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const url = process.argv[2] || "http://localhost:5199/";
const withModel = process.argv.includes("--model");
const goal = "Add the Mechanical Keyboard to cart twice";
const here = path.dirname(fileURLToPath(import.meta.url));
const profileDir = path.join(here, "..", ".e2e-profile");

const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true,
  viewport: { width: 1440, height: 900 },
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"],
});
const page = ctx.pages()[0] || (await ctx.newPage());
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));

const cartCount = async () => Number((await page.locator("#cart-count").innerText().catch(() => "NaN")).trim());

try {
  await page.goto(url, { waitUntil: "load" });
  await page.evaluate((enable) => {
    // Consent lives under eo_perm:* (src/lib/permissions.ts); start from a clean slate each run.
    for (const k of Object.keys(localStorage)) if (k.startsWith("eo_perm") || k.includes("model_permission")) localStorage.removeItem(k);
    localStorage.setItem("eo_perm_migrated", "1");
    if (!enable) localStorage.setItem("eo_perm:model:liquid-lfm", JSON.stringify({ decision: "deny", at: Date.now() }));
  }, withModel);
  await page.reload({ waitUntil: "load" });

  await page.locator("#btn-launch-chat").click();
  if (withModel) {
    // The banner's Download opens the permission prompt; option 1 downloads for this session.
    await page.getByRole("button", { name: "Download", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^1\s*Download/ }).click();
    const t0 = Date.now();
    const status = page.getByText(/^(Decisions: Liquid|Decision model failed)/);
    await status.waitFor({ timeout: 15 * 60_000 });
    const statusText = await status.innerText();
    if (statusText.startsWith("Decision model failed")) throw new Error(statusText);
    console.log(`model ready in ${Math.round((Date.now() - t0) / 1000)} s`);
  }

  const before = await cartCount();
  const box = page.getByPlaceholder(/^Ask about anything/);
  await box.fill(goal);
  await box.press("Enter");

  // Clicks may need a confirmation in the chat; accept one if it appears.
  const confirm = page.locator("[data-g4-widget]").getByRole("button", { name: /^(Confirm|Run|Execute|Allow)/ }).last();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && (await cartCount()) < before + 2) {
    if (await confirm.isVisible().catch(() => false)) await confirm.click().catch(() => {});
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(1500);
  const after = await cartCount();
  await page.screenshot({ path: path.join(here, "..", ".e2e-profile", `result-${withModel ? "model" : "fallback"}.png`) });

  // With --model, the click must have been chosen by Liquid (its name is in the confirm card and
  // chat trace), not by the keyword heuristic or another tier.
  const widgetText = await page.locator("[data-g4-widget]").first().innerText();
  const decidedByLiquid = widgetText.includes("Liquid LFM2.5");
  const ok = after === before + 2 && (!withModel || decidedByLiquid);
  console.log(
    `${ok ? "PASS" : "FAIL"} [${withModel ? "liquid model" : "keyword fallback"}] cart ${before} -> ${after} (expected ${before + 2})` +
      (withModel ? `, decided by Liquid: ${decidedByLiquid}` : "")
  );
  process.exitCode = ok ? 0 : 1;
} finally {
  await ctx.close();
}
