// Builds cases/ (PNG + cases.json). Run once, then freeze. Usage: node gen_cases.mjs
import { chromium } from "../../frontend/node_modules/playwright/index.mjs"; import fs from "node:fs"; import crypto from "node:crypto";
const SITES = ["https://paulcreates.online/", "https://en.wikipedia.org/wiki/Programmable_logic_controller", "https://developer.mozilla.org/en-US/docs/Web/HTML", "https://www.python.org/"];
fs.mkdirSync("cases", { recursive: true }); const cases = []; const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const browser = await chromium.launch();
for (const url of SITES) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 }); const page = await ctx.newPage(); const host = new URL(url).hostname.replace(/^www\./, "").split(".").slice(-2, -1)[0];
  try {
    await page.goto(url, { waitUntil: "load", timeout: 45000 }); await page.waitForTimeout(3000);
    const picks = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width >= 100 && r.height >= 10 && r.height < 600 && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0.5; };
      const txt = (e) => (e.innerText || "").replace(/\s+/g, " ").trim();
      const out = []; const mark = (e, kind) => { e.setAttribute("data-ocrcase", String(out.length)); out.push({ kind, text: txt(e) }); };
      const outside = (e) => !e.closest("nav, header, footer, aside, [role=navigation]");
      const h1 = [...document.querySelectorAll("h1")].find((e) => vis(e) && txt(e).length > 3); if (h1) mark(h1, "heading1");
      const h2 = [...document.querySelectorAll("h2")].find((e) => vis(e) && outside(e) && txt(e).length > 3); if (h2) mark(h2, "heading2");
      [...document.querySelectorAll("p")].filter((e) => vis(e) && outside(e) && txt(e).length >= 80 && txt(e).length <= 500).slice(0, 2).forEach((e) => mark(e, "paragraph"));
      const nav = [...document.querySelectorAll("header nav, nav")].find((e) => vis(e) && e.getBoundingClientRect().height < 80 && txt(e).length >= 10 && txt(e).length <= 200); if (nav) mark(nav, "navstrip");
      return out;
    });
    for (let i = 0; i < picks.length; i++) {
      const loc = page.locator(`[data-ocrcase="${i}"]`).first(); await loc.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      const buf = await loc.screenshot(); const id = `R-${host}-${picks[i].kind}-${i}`; fs.writeFileSync(`cases/${id}.png`, buf);
      cases.push({ id, set: "R", kind: picks[i].kind, source: url, text: picks[i].text, sha256: sha(buf) });
    }
  } catch (e) { console.log("site failed", url, e.message.slice(0, 120)); }
  await ctx.close();
}
// Set S: synthetic canvas images
function wrap() {} // stub: the real wrap and noise are passed in the page (see evaluate below)
const S = [
  ["bold-large", "Industrial tools that run in a browser. AI that runs on your device.", (c, t) => { c.fillStyle = "#0b1020"; c.fillRect(0, 0, 1000, 160); c.fillStyle = "#fff"; c.font = "bold 40px Helvetica, Arial"; wrap(c, t, 30, 60, 940, 48); }, 1000, 160],
  ["small-gray-ui", "Industrial tools that run in a browser. AI that runs on your device.", (c, t) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 640, 40); c.fillStyle = "#6b7280"; c.font = "11px Helvetica, Arial"; c.fillText(t, 10, 25); }, 640, 40],
  ["low-contrast", "Open the OpenPLC Web Studio and run the demo program", (c, t) => { c.fillStyle = "#9a9a9a"; c.fillRect(0, 0, 700, 70); c.fillStyle = "#6a6a6a"; c.font = "20px Helvetica, Arial"; c.fillText(t, 20, 42); }, 700, 70],
  ["rotated-4deg", "Programmable logic controllers scan inputs and set outputs", (c, t) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 760, 140); c.fillStyle = "#111"; c.font = "24px Helvetica, Arial"; c.translate(40, 60); c.rotate(4 * Math.PI / 180); c.fillText(t, 0, 0); }, 760, 140],
  ["blur-noise", "Download resume as PDF or write an email", (c, t, noise) => { c.fillStyle = "#f4f4f4"; c.fillRect(0, 0, 620, 80); c.filter = "blur(1px)"; c.fillStyle = "#222"; c.font = "22px Helvetica, Arial"; c.fillText(t, 20, 48); c.filter = "none"; noise(c, 620, 80, 28); }, 620, 80],
  ["gradient-photo-bg", "Save 20 percent on all keyboards this week", (c, t) => { const g = c.createLinearGradient(0, 0, 800, 200); g.addColorStop(0, "#2b5876"); g.addColorStop(1, "#e8a87c"); c.fillStyle = g; c.fillRect(0, 0, 800, 200); for (let i = 0; i < 14; i++) { c.fillStyle = `rgba(255,255,255,${0.05 + (i % 4) * 0.03})`; c.beginPath(); c.arc(60 + i * 55, 40 + (i * 37) % 150, 18 + (i % 5) * 9, 0, 7); c.fill(); } c.fillStyle = "#fff"; c.font = "bold 32px Helvetica, Arial"; c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 4; c.fillText(t, 30, 110); }, 800, 200],
  ["button", "Download resume (PDF)", (c, t) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 300, 70); c.fillStyle = "#2563eb"; c.beginPath(); c.roundRect(15, 12, 270, 46, 12); c.fill(); c.fillStyle = "#fff"; c.font = "600 17px Helvetica, Arial"; c.fillText(t, 40, 41); }, 300, 70],
  ["italic-serif", "Programmable logic controllers scan inputs, run the program, and set outputs.", (c, t) => { c.fillStyle = "#faf7f0"; c.fillRect(0, 0, 900, 70); c.fillStyle = "#2a2a2a"; c.font = "italic 24px Georgia, serif"; c.fillText(t, 20, 43); }, 900, 70],
  ["monospace-code", "const result = await parser.parse(pdfBytes);", (c, t) => { c.fillStyle = "#1e1e1e"; c.fillRect(0, 0, 520, 50); c.fillStyle = "#d4d4d4"; c.font = "14px Menlo, monospace"; c.fillText(t, 14, 31); }, 520, 50],
  ["three-line-paragraph", "A router sends each text line to one of four recognizers. The recognizers read small crops of text. Results are merged into one page of Markdown.", (c, t) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 520, 110); c.fillStyle = "#222"; c.font = "16px Helvetica, Arial"; wrap(c, t, 16, 30, 488, 24); }, 520, 110],
  ["prices-numbers", "Total: $1,249.50 - Order #48213 - 12 Dec 2026", (c, t) => { c.fillStyle = "#fff"; c.fillRect(0, 0, 640, 60); c.fillStyle = "#111"; c.font = "20px Helvetica, Arial"; c.fillText(t, 16, 38); }, 640, 60],
  ["spaced-capitals", "SAVE 20% ON ALL KEYBOARDS THIS WEEK", (c, t) => { c.fillStyle = "#111827"; c.fillRect(0, 0, 720, 70); c.fillStyle = "#fbbf24"; c.font = "bold 22px Helvetica, Arial"; c.letterSpacing = "4px"; c.fillText(t, 20, 43); }, 720, 70],
];
const sp = await browser.newPage(); await sp.setContent("<canvas id=c></canvas>");
for (const [name, text, draw, w, h] of S) {
  const dataUrl = await sp.evaluate(([drawSrc, text, w, h]) => {
    const wrap = (c, t, x, y, maxW, lh) => { let line = ""; for (const word of t.split(" ")) { const test = line ? line + " " + word : word; if (c.measureText(test).width > maxW && line) { c.fillText(line, x, y); line = word; y += lh; } else line = test; } c.fillText(line, x, y); };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const noise = (c, w, h, amp) => { const d = c.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (rnd() - 0.5) * amp * 2; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } c.putImageData(d, 0, 0); };
    const cv = document.getElementById("c"); cv.width = w; cv.height = h; const c = cv.getContext("2d"); new Function("c", "t", "noise", "wrap", `(${drawSrc})(c,t,noise)`)(c, text, noise, wrap); return cv.toDataURL("image/png");
  }, [draw.toString(), text, w, h]);
  const buf = Buffer.from(dataUrl.split(",")[1], "base64"); const id = `S-${name}`; fs.writeFileSync(`cases/${id}.png`, buf);
  cases.push({ id, set: "S", kind: "synthetic", source: "canvas", text, sha256: sha(buf) });
}
await browser.close();
fs.writeFileSync("cases/cases.json", JSON.stringify({ note: "Answers are element innerText (R) or the string drawn (S, synthetic).", created: new Date().toISOString(), cases }, null, 2));
console.log(cases.length, "cases:", cases.filter((c) => c.set === "R").length, "R,", cases.filter((c) => c.set === "S").length, "S");
