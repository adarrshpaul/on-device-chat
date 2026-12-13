// Panel gate for Phase 1 (P1 to P4 in benchmarks/memory_observations/PREREG.md). Real widget in Chromium, local fixtures.
// Usage: node serve.mjs 4351 <widgetDir> &  then  node test_observations_panel.mjs http://127.0.0.1:4351 [out.json]
import { chromium } from "playwright"; import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:4351";
const outFile = process.argv[3] || new URL("./results/observations-panel.json", import.meta.url);
let pass = 0, fail = 0; const out = [];
const ok = (c, m, extra = "") => { (c ? pass++ : fail++); out.push({ ok: !!c, m, extra }); console.log(c ? "  PASS" : "  FAIL", m, extra); };
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
const ready = () => page.waitForFunction(() => window.__widgetReady);
const ask = async (g) => { await page.evaluate(() => window.EdgeOperator.open()); const back = page.getByRole("button", { name: /Back to Chat/ }); if (await back.isVisible().catch(() => false)) await back.click();
  const b = page.getByPlaceholder(/^Ask about anything/).first(); await b.waitFor(); await b.fill(g); await b.press("Enter"); };
const openProfiles = async () => { await page.evaluate(() => window.EdgeOperator.open());
  await page.locator("[data-g4-widget] button:has(svg.lucide-ellipsis), [data-g4-widget] button:has(svg.lucide-more-horizontal)").first().click();
  await page.locator("[data-g4-widget]").getByRole("button", { name: "Profiles & memory" }).click(); await page.getByTestId("profile-panel").waitFor(); };
const orders = () => page.getByTestId("lesson-order").allInnerTexts().catch(() => []);

await page.goto(base + "/shop2/index.html"); await ready(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.goto(base + "/shop2/index.html"); await ready();
await page.evaluate(() => window.EdgeOperator.open()); await page.getByPlaceholder(/^Ask about anything/).first().waitFor(); await page.waitForTimeout(1500);

// P1: a run makes a lesson. The panel shows the order text and an evidence list with a date and an outcome.
await ask("go to my cart"); await page.waitForURL(/cart\.html/, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1200);
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles();
await page.getByTestId("lessons-list").getByText(/menu button/).waitFor({ timeout: 8000 }).catch(() => {});
const o1 = (await orders()).join(" | ");
ok(/Worked 1 time\. No failures\./.test(o1), "P1a the panel shows the order text for a new lesson", o1);
await page.getByText(/^Evidence \(1\)/).first().click().catch(() => {});
const ev1 = (await page.getByTestId("lesson-evidence").allInnerTexts().catch(() => [])).join(" | ");
ok(/\d{4}-\d{2}-\d{2} worked \(agent, run run-[0-9a-f]{12}\)/.test(ev1), "P1b the evidence list has a date, an outcome, the source and a run id", ev1);
await page.goto(base + "/shop2/index.html"); await ready(); await ask("go to my cart"); await page.waitForURL(/cart\.html/, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1200);
await page.goto(base + "/shop2/index.html"); await ready(); await openProfiles();
await page.getByTestId("lessons-list").getByText(/menu button/).waitFor({ timeout: 8000 }).catch(() => {});
const o2 = (await orders()).join(" | ");
ok(/Worked 2 times\. No failures\./.test(o2) && (await page.getByTestId("lessons-list").innerText()).includes("worked 2×"), "P1c a second run adds to the same lesson (2 wins, no duplicate)", o2);
const ec2 = await page.getByTestId("evidence-count").innerText().catch(() => "");
ok(/^2 evidence entries/.test(ec2), "P1d the panel counts the evidence entries", ec2);

// P2: the site page section, and the markdown download
const heading = await page.getByRole("heading", { name: "What I know about this site" }).isVisible().catch(() => false);
ok(heading, "P2a the panel has the section 'What I know about this site'");
const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }).catch(() => null), page.getByRole("button", { name: "Download as markdown" }).click().catch(() => {})]);
const md = dl ? fs.readFileSync(await dl.path(), "utf8") : "";
ok(/# What I know about http:\/\/127\.0\.0\.1:\d+/.test(md) && md.includes("Links are behind the menu button") && /Worked 2 times\. No failures\./.test(md), "P2b the markdown file holds the origin, the lesson note and its order text", md.replace(/\s+/g, " ").slice(0, 160));

// P3: Delete on a lesson deletes its evidence
await page.getByRole("button", { name: /Delete lesson Links are behind the menu button/ }).click().catch(() => {}); await page.waitForTimeout(700);
const ec3 = await page.getByTestId("evidence-count").innerText().catch(() => "");
ok(/^0 evidence entries/.test(ec3) && !/menu button/.test(await page.getByTestId("lessons-list").innerText().catch(() => "x")), "P3 deleting a lesson deletes its evidence (count 0)", ec3);

// P4: a profile saved before Phase 1 (old fixture) shows 'Order unknown' for each lesson
const snap = fs.readFileSync(new URL("../../frontend/tests/fixtures/old_lessons.snap", import.meta.url));
const profile = { format: "edge-operator-profile", version: 1, exportedAt: new Date().toISOString(), origin: "http://old.example", profile: { id: "p_old", name: "Old", createdAt: 1, prefs: { graphMemory: true, learnFromBrowsing: true, notes: "" } },
  graph: { engine: "fixture", signedSnapshotB64: snap.toString("base64"), keyB64: Buffer.alloc(32, 7).toString("base64") } };
await page.locator("[data-g4-widget] input[type=file]").setInputFiles({ name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(profile)) }).catch(() => {});
await page.getByTestId("profile-panel").getByText("Profile imported.").waitFor({ timeout: 10000 }).catch(() => {});
await page.getByTestId("lessons-list").getByText(/menu button/).waitFor({ timeout: 8000 }).catch(() => {});
const o4 = await orders();
ok(o4.length === 3 && o4.every((t) => /Order unknown \(saved before evidence was recorded\)\./.test(t)), "P4 3 old lessons each show 'Order unknown (saved before evidence was recorded)'", o4.join(" | ").slice(0, 200));

console.log(`${pass} passed, ${fail} failed`, errs.length ? `pageerrors: ${errs.slice(0, 3).join(" | ")}` : "");
fs.writeFileSync(outFile, JSON.stringify({ pass, fail, out, errs }, null, 2));
await browser.close(); process.exitCode = fail ? 1 : 0;
