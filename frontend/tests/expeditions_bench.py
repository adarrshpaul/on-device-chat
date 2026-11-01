"""Expeditions benchmark: does the real EdgeOperator widget reach each expedition's goal from its suggested prompt?

Usage: python3 tests/expeditions_bench.py <base-url> <out.json>
  e.g. python3 tests/expeditions_bench.py http://localhost:8765/expeditions/ results.json

Each run: fresh browser context, open the page, open the widget, type the prompt, accept permission prompts
(option 1 = this time only), and poll window.__expeditions[id] for up to TIMEOUT_S. No model downloads are
accepted, so this measures the default no-download path (keyword reflex + page index).
"""
import json, sys, time
from playwright.sync_api import sync_playwright

TASKS = [
    ("archive", "archive.html", "Open the 1987 field report about the Kessock lighthouse"),
    ("labyrinth", "labyrinth.html", "Go to the lighthouse keepers' rota"),
    ("vault", "vault.html", "Show me the warranty terms for the Model K"),
    ("atlas", "atlas.html", "How do I start a return for my ticket?"),
    ("signal", "signal.html", "Switch the beacon to night mode"),
    ("customs", "customs.html", "Fill the customs declaration for Ada Lovelace from Portugal, travelling for research, and submit it"),
]
TIMEOUT_S = 45

def run(base, out):
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for task_id, page_name, prompt in TASKS:
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:160]))
            t0 = time.time()
            ok = False
            try:
                page.goto(base + page_name, wait_until="networkidle")
                page.evaluate("sessionStorage.clear(); window.__expeditions = {}")
                page.click("#g4-floating-launcher")
                page.wait_for_timeout(800)
                box = page.get_by_placeholder("Ask about anything", exact=False)
                box.fill(prompt)
                box.press("Enter")
                while time.time() - t0 < TIMEOUT_S:
                    try:
                        if page.locator("[role=dialog][aria-modal=true] .g4-perm-btn-primary").count():
                            page.keyboard.press("1")
                        ok = page.evaluate("(() => { try { return JSON.parse(sessionStorage.getItem('expeditions') || '{}')[%r] === true } catch (e) { return false } })()" % task_id)
                    except Exception:
                        pass  # page may be navigating (multi-page tasks)
                    if ok:
                        break
                    page.wait_for_timeout(1000)
                last = page.locator(".g4-msg-assistant").last
                reply = last.inner_text()[:200] if last.count() else ""
            except Exception as e:
                reply = f"harness error: {e}"[:200]
            results.append({"task": task_id, "solved": ok, "seconds": round(time.time() - t0, 1),
                            "final_url": page.url.split("/")[-1], "last_reply": reply, "page_errors": errors[:3]})
            print(json.dumps(results[-1]))
            ctx.close()
        browser.close()
    solved = sum(r["solved"] for r in results)
    summary = {"solved": solved, "total": len(results), "results": results}
    json.dump(summary, open(out, "w"), indent=1)
    print(f"SOLVED {solved}/{len(results)}")

if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
