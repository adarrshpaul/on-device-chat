"""Exploration depth: on-device-chat's A11yTreeEngine.scan() vs Chrome's full accessibility tree (CDP), on live sites."""
import json, sys
from playwright.sync_api import sync_playwright
BUNDLE = sys.argv[1]
SITES = [
  "https://en.wikipedia.org/wiki/Web_browser",
  "https://github.com/ChromeDevTools/chrome-devtools-mcp",
  "https://developer.mozilla.org/en-US/docs/Web/HTML",
  "https://www.python.org/",
  "https://demo.opencart.com/",
  "https://www.bbc.com/news",
]
ROLES = {"button","link","textbox","searchbox","combobox","checkbox","radio","switch","menuitem","menuitemcheckbox","menuitemradio","tab","option","slider","spinbutton","listbox"}
rows = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for url in SITES:
        ctx = b.new_context(viewport={"width":1440,"height":900}, bypass_csp=True,
                            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36")
        pg = ctx.new_page()
        r = {"site": url.split("/")[2]}
        try:
            pg.goto(url, wait_until="domcontentloaded", timeout=45000); pg.wait_for_timeout(3500)
            cdp = ctx.new_cdp_session(pg)
            nodes = cdp.send("Accessibility.getFullAXTree")["nodes"]
            inter = [n for n in nodes if not n.get("ignored") and n.get("role",{}).get("value") in ROLES]
            r["chrome_ax_interactive"] = len(inter)
            r["chrome_ax_hidden_or_collapsed"] = sum(1 for n in inter if any(pp.get("name") in ("expanded",) and pp["value"]["value"] is False for pp in n.get("properties",[])))
            pg.add_script_tag(path=BUNDLE); pg.wait_for_timeout(1500)
            r["ours_default_scan"] = pg.evaluate("window.A11yTreeEngine.scan().length")
            r["ours_full_page_scan"] = pg.evaluate("window.A11yTreeEngine.scan({viewportOnly:false,maxItems:100000}).length")
            r["dom_interactive_any_visibility"] = pg.evaluate("""document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=combobox],summary').length""")
            r["collapsed_triggers"] = pg.evaluate("document.querySelectorAll('[aria-expanded=false],details:not([open])>summary').length")
            r["same_origin_links"] = pg.evaluate("new Set([...document.querySelectorAll('a[href]')].map(a=>{try{const u=new URL(a.href);return u.origin===location.origin?u.pathname:null}catch(e){return null}}).filter(Boolean)).size")
            r["coverage_default_pct"] = round(100*r["ours_default_scan"]/max(1,r["chrome_ax_interactive"]),1)
        except Exception as e:
            r["error"] = str(e)[:120]
        rows.append(r); print(json.dumps(r)); ctx.close()
    b.close()
json.dump(rows, open(sys.argv[2],"w"), indent=1)
