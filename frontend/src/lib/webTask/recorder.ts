/**
 * Records this site's pages into graph memory from the live DOM (§9: links that exist on the page, nothing
 * hardcoded). Runs only after the user opened the widget once on this site ("eo_memory_on") and only while the
 * active profile has graph memory on.
 */
import { deepQuerySelectorAll, isWidgetElement } from "../domUtils";
import { graphMemory } from "../memory/graphMemory";
import { profileStore } from "../memory/profileStore";
import { matchScore, pageKey } from "./dom";

/** The explorer reads only plain pages: no query string and no action words, so a GET cannot add, buy or subscribe. */
const ACTION_PATH = /(^|[/_\-.])(add|buy|order|cart\/add|checkout\/|subscribe|confirm|vote|follow|apply|redeem|like|share|claim|join|accept|approve|send|pay)([/_\-.]|$)/i;
function safeToFetch(l: { key: string; label: string }): boolean {
  return !l.key.includes("?") && !RISKY.test(l.key) && !RISKY.test(l.label) && !ACTION_PATH.test(l.key);
}
import type { PageObservation } from "../memory/graphCore";

const ON_KEY = "eo_memory_on";
const NAV_KEY = "eo_last_nav";
/** Links the explorer never fetches: they can change state on badly built sites even with GET. */
const RISKY = /log\s?out|sign\s?out|delete|remove|unsubscribe|cancel|logout|signout|empty|clear|reset|destroy|\.(pdf|zip|exe|dmg|mp4|mp3|png|jpe?g|gif|webp|svg|csv|xlsx?)$/i;

export function memoryActivated(): boolean { try { return localStorage.getItem(ON_KEY) === "1"; } catch { return false; } }
export function activateMemory() { try { localStorage.setItem(ON_KEY, "1"); } catch { /* blocked */ } }

function linksOf(root: ParentNode, base: string): Array<{ label: string; key: string }> {
  const out: Array<{ label: string; key: string }> = [];
  const anchors = root === document ? deepQuerySelectorAll<HTMLAnchorElement>("a[href]") : Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]"));
  for (const a of anchors) {
    if (root === document && isWidgetElement(a)) continue;
    const href = a.getAttribute("href") || "";
    if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) continue;
    let u: URL; try { u = new URL(href, base); } catch { continue; }
    if (u.origin !== location.origin) continue;
    const label = (a.getAttribute("aria-label") || a.textContent || a.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    out.push({ label, key: pageKey(u) });
  }
  return out;
}

export function observeCurrentPage(): PageObservation {
  return { key: pageKey(), title: document.title, h1: document.querySelector("h1")?.textContent?.trim() || "", links: linksOf(document, location.href) };
}

/** Remember the link the user or agent follows, to count it as a real transition on the next page. */
export function markNavigation(label: string) {
  try { sessionStorage.setItem(NAV_KEY, JSON.stringify({ from: pageKey(), label: label.slice(0, 80), ts: Date.now() })); } catch { /* blocked */ }
}

export async function recordCurrentPage(): Promise<void> {
  if (!memoryActivated()) return;
  const prof = await profileStore.active();
  if (!prof.prefs.graphMemory) return;
  const obs = observeCurrentPage();
  await graphMemory.write(prof.id, (g) => {
    g.recordPage(obs);
    try {
      const raw = sessionStorage.getItem(NAV_KEY);
      if (raw) { const n = JSON.parse(raw); if (Date.now() - n.ts < 15000 && n.from !== obs.key) g.recordTransition(n.from, obs.key, n.label); sessionStorage.removeItem(NAV_KEY); }
    } catch { /* bad entry */ }
  });
}

let browsingHooked = false;
/** With "learn from my browsing" on, a click on a same-origin link is noted (locally) as a transition. */
export function hookBrowsing() {
  if (browsingHooked || typeof document === "undefined") return; browsingHooked = true;
  document.addEventListener("click", (e) => {
    const prof = profileStore.peek();
    if (!memoryActivated() || !prof?.prefs.graphMemory || !prof.prefs.learnFromBrowsing) return;
    const a = (e.composedPath?.()[0] as Element | undefined)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || isWidgetElement(a)) return;
    try { if (new URL(a.href).origin !== location.origin) return; } catch { return; }
    markNavigation((a.textContent || a.getAttribute("aria-label") || "").trim());
  }, true);
}

/**
 * Reads same-origin pages linked from this page (breadth-first, GET only, HTML parsed with DOMParser, no
 * scripts run) and records them, until a page matching target is found or the budget is used.
 */
export async function exploreSite(profileId: string, target: string, budget = 20, depth = 2): Promise<{ fetched: number; found: boolean }> {
  const seen = new Set<string>([pageKey()]);
  let frontier = observeCurrentPage().links.filter(safeToFetch);
  let fetched = 0; let found = false;
  for (let d = 0; d < depth && !found && frontier.length; d++) {
    const next: typeof frontier = [];
    const batch = frontier.filter((l) => { if (seen.has(l.key)) return false; seen.add(l.key); return true; });
    for (let i = 0; i < batch.length && fetched < budget && !found; i += 4) {
      const group = batch.slice(i, i + 4).slice(0, budget - fetched);
      const pages = await Promise.all(group.map(async (l) => {
        try {
          const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3000);
          const res = await fetch(l.key, { credentials: "same-origin", redirect: "follow", signal: ctl.signal, headers: { Accept: "text/html" } });
          clearTimeout(t);
          if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return null;
          const html = await res.text(); const doc = new DOMParser().parseFromString(html, "text/html");
          const url = new URL(res.url || l.key, location.href);
          return { key: pageKey(url), title: doc.title || l.label, h1: doc.querySelector("h1")?.textContent?.trim() || "", links: linksOf(doc, url.href) } as PageObservation;
        } catch { return null; }
      }));
      fetched += group.length;
      await graphMemory.write(profileId, (g) => { for (const p of pages) if (p) g.recordPage(p); });
      for (const p of pages) if (p) {
        if (Math.max(matchScore(p.title, target), matchScore(p.h1 || "", target)) >= 0.85) found = true;
        next.push(...p.links.filter(safeToFetch));
      }
    }
    frontier = next;
  }
  return { fetched, found };
}
