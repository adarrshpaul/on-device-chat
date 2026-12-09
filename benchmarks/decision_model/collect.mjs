// Collects up to 18 visible interactive elements per page (DOM order), in the routeBrowserStep format
// { selector, role, text }. Output is written once and then frozen; the eval never re-collects.
// Usage: node collect.mjs <fixturesBase> <demoBase>  -> pages.json
import { chromium } from "playwright"; import fs from "node:fs";
const [fx = "http://127.0.0.1:4350", demo = "http://127.0.0.1:5199"] = process.argv.slice(2);
const pages = { demo: demo + "/", shop: fx + "/shop/index.html", shop_product: fx + "/shop/product.html?id=zen-buds", shop2: fx + "/shop2/index.html", shop2_results: fx + "/shop2/results.html?q=keyboard", ide: fx + "/ide/index.html" };
const b = await chromium.launch(); const out = {};
for (const [k, url] of Object.entries(pages)) {
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); await p.goto(url, { waitUntil: "load" }); await p.waitForTimeout(800);
  out[k] = { url: url.replace(fx, "").replace(demo, "demo:"), candidates: await p.evaluate(() => {
    const sel = (e) => e.id ? "#" + e.id : e.tagName.toLowerCase() + (e.getAttribute("name") ? `[name="${e.getAttribute("name")}"]` : e.getAttribute("href") ? `[href="${e.getAttribute("href")}"]` : "");
    const els = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button]")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest("[data-g4-widget], #chat-widget"); });
    return els.slice(0, 18).map((e) => ({ selector: sel(e), role: e.getAttribute("role") || (e.tagName === "A" ? "link" : e.tagName === "INPUT" ? "textbox" : e.tagName.toLowerCase()),
      text: (() => { let t = (e.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.value || "").replace(/\s+/g, " ").trim();
        // Like the widget: generic labels get their row/card name ("Add to Cart (Mechanical Keyboard)").
        // Container list from workflowPredictor.ts; row text minus the element's own label.
        const row = e.closest("tr, li, article, [role='row'], [role='listitem'], [class*='card'], [class*='product'], [class*='item'], [class*='row']");
        const rt = row ? row.innerText.replace(t, "").replace(/\s+/g, " ").trim() : "";
        if (rt && t.length < 25) t += ` (${rt.slice(0, 40)})`; return t.slice(0, 80); })() }));
  }) };
  await p.close();
}
fs.writeFileSync("pages.json", JSON.stringify(out, null, 1)); await b.close();
for (const [k, v] of Object.entries(out)) { console.log("##", k, v.url); v.candidates.forEach((c, i) => console.log(`  ${i} <${c.role}> "${c.text}" [${c.selector}]`)); }
