// Set T of PLAN2.md: one 8-word line at fixed angles. No download. Run once, then freeze. Usage: node gen_rotation.mjs
import { chromium } from "../../frontend/node_modules/playwright/index.mjs"; import fs from "node:fs"; import crypto from "node:crypto";
const TEXT = "Press the green button to start the pump"; const ANGLES = [0, 2, 4, 8, 15, -4, -10];
const browser = await chromium.launch(); const page = await browser.newPage(); await page.setContent("<canvas id=c></canvas>"); const cases = [];
for (const a of ANGLES) {
  const url = await page.evaluate(([text, a]) => { const cv = document.getElementById("c"); cv.width = 640; cv.height = 220; const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, 640, 220); c.translate(320, 110); c.rotate((a * Math.PI) / 180); c.fillStyle = "#111"; c.font = "24px Helvetica, Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 0, 0); return cv.toDataURL("image/png"); }, [TEXT, a]);
  const buf = Buffer.from(url.split(",")[1], "base64"); const id = `T-angle${a}`; fs.writeFileSync(`cases/${id}.png`, buf);
  cases.push({ id, set: "T", kind: "synthetic", angle: a, source: "canvas", text: TEXT, sha256: crypto.createHash("sha256").update(buf).digest("hex") });
}
await browser.close(); fs.writeFileSync("cases/cases-T.json", JSON.stringify({ note: "Synthetic rotated line. Answer is the string drawn.", cases }, null, 2)); console.log(cases.length, "cases");
