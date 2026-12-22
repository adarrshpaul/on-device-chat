/**
 * On-Screen Spatial Perception & Viewport Grounding (Siri-Style Vision Awareness)
 *
 * Provides instant, on-device awareness of the active visible screen:
 * 1. Viewport Bounding: Filters DOM elements to what is physically visible in the viewport.
 * 2. Visual Scene Description: Synthesizes a natural, concise summary of the on-screen view
 *    (headings, primary actions, inputs, products/prices) without dumping raw selectors.
 * 3. Spatial Reference Resolution: Translates relative spatial commands:
 *    - "click the top button", "click the first item", "click the second add to cart",
 *      "the button at the bottom", "the last button".
 *
 * 100% on-device (zero cloud requests) adhering to Rule §7.
 */

import { smartQuerySelectorAll } from "./domUtils.ts";

export interface VisibleElement {
  element: HTMLElement;
  tag: string;
  text: string;
  rect: DOMRect;
  role?: string;
  isClickable: boolean;
  isInput: boolean;
}

export interface ScreenPerceptionSummary {
  headline: string;
  visibleHeadings: string[];
  primaryActions: string[];
  interactiveCount: number;
  naturalSummary: string;
}

export class OnScreenPerception {
  private static readonly SCREEN_QUERY_PATTERNS = [
    /\b(what'?s on (?:my |the )?screen|what do you see|what is visible|what am i looking at|describe (?:the |this )?(?:page|screen|view)|summarize (?:the |this )?(?:page|screen)|what can i do here)\b/i,
    /\bwhat(?:'?s| is) (?:on|in) (?:this|the) (?:page|site|website)\b|\b(?:summ[ae]r[iy][sz]e|sum up) (?:this|the|it)\b/i,
    /\b(what is this (?:site|website|page|place)|what'?s this (?:site|website|page)|what (?:site|website) is this|what does this (?:site|website|page) do|what can i do (?:on|with) this (?:site|website|page)|help me get around|how do i use this (?:site|website))\b/i,
    /\b(what products are (?:on this page|here|visible)|what items are visible)\b/i,
  ];

  private static readonly SPATIAL_COMMAND_PATTERNS = [
    /\b(?:click|tap|select|press)\s+(?:the\s+)?(first|second|third|top|bottom|last|left|right)\s+([a-z0-9\s\-]+)/i,
    /\b(?:the\s+)?(first|second|third|top|bottom|last)\s+(?:one|button|item|card|link)\b/i,
  ];

  private static readonly SITE_QUERY = /\b(this (?:site|website)|what can i do here|what is this page|what'?s this page|what does this page do|get around|how do i use|what(?:'?s| is) (?:on|in) (?:this|the) (?:page|site|website))\b/i;

  /** "What is this site / what can I do here": an overview of the whole page. Other screen questions: the viewport. */
  static answerScreenQuery(query: string): ScreenPerceptionSummary {
    return this.SITE_QUERY.test(query) ? this.describeSite() : this.describeCurrentScreen();
  }

  /**
   * Overview of the whole page (not only the viewport), read from the live DOM:
   * name (og:site_name or <title>), what it is (meta description, else the first long paragraph),
   * sections (h2 of the page) and menu links (<nav>/<header> links). Commands named in the reply use real labels.
   */
  static describeSite(): ScreenPerceptionSummary {
    if (typeof document === "undefined") return this.describeCurrentScreen();
    const clean = (t: string | null | undefined) => (t || "").replace(/\s+/g, " ").trim();
    const label = (t: string | null | undefined) => clean(t).replace(/^[^\p{L}\p{N}]+/u, "");
    const meta = (sel: string) => clean(document.querySelector<HTMLMetaElement>(sel)?.content);
    const inWidget = (el: Element) => !!el.closest("[data-g4-widget]");
    const shown = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect?.(); return !!r && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
    const alnum = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

    // Name: og:site_name; else the <title> part that matches the hostname (site), the other part is the page.
    const host = alnum(location.hostname.replace(/^www\./, ""));
    const parts = clean(document.title).split(/\s+[·|—–-]\s+/).map(clean).filter(Boolean);
    const hostCore = host.replace(/(?:com|org|net|io|online|dev|co|uk|app)+$/, "");
    const siteIdx = parts.length < 2 && !meta('meta[property="og:site_name"]') ? -1
      : parts.findIndex((x) => { const a = alnum(x); return a.length >= 3 && (host.includes(a) || (hostCore.length >= 3 && a.includes(hostCore))); });
    const site = meta('meta[property="og:site_name"]') || (siteIdx >= 0 ? parts[siteIdx] : "");
    const pageName = parts.find((_, k) => k !== siteIdx) || "";
    const h1 = clean([...document.querySelectorAll("h1")].find((h) => !inWidget(h))?.textContent);
    const name = (site && pageName && alnum(site) !== alnum(pageName)) ? pageName : (site || pageName || h1 || location.hostname);
    const where = name !== site && site ? ` (${site})` : "";

    // What it is: meta description; else the first long paragraph, cut at a sentence end.
    let about = meta('meta[name="description"]') || meta('meta[property="og:description"]');
    if (!about) about = clean([...document.querySelectorAll("main p, article p, p")].find((p) => !inWidget(p) && clean(p.textContent).length >= 60)?.textContent);
    if (!about && h1 && alnum(h1) !== alnum(name)) about = h1;
    if (about.length > 260) { const cut = about.slice(0, 260); const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? ")); about = end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + " …"; }

    const uniq = (xs: string[], skip: string[] = []) => {
      const seen = new Set(skip.map(alnum)); const out: string[] = [];
      for (const x of xs) { const k = alnum(x); if (k && x.length <= 40 && !seen.has(k)) { seen.add(k); out.push(x); } }
      return out;
    };
    // Sections: h2 in the page body (not in menus, sidebars, header or footer).
    const heads = (tag: string) => uniq([...document.querySelectorAll(tag)].filter((h) => !inWidget(h) && !h.closest("nav, aside, header, footer, [role=navigation]")).map((h) => label(h.textContent)), [name]);
    let sections = heads("h2"); if (!sections.length) sections = heads("h3"); // pages that start their content at h3
    sections = sections.slice(0, 8);
    // Menu: links in <nav>/<header> to another page (no skip links, no "#" links, no buttons). Visible ones first.
    const here = location.href.split("#")[0];
    const links = [...document.querySelectorAll<HTMLAnchorElement>("nav a[href], header a[href], [role=navigation] a[href]")]
      .filter((a) => {
        if (inWidget(a) || /^skip\b/i.test(clean(a.textContent))) return false;
        if (/^(mailto|tel):/i.test(a.href)) return true;
        if (!/^https?:/.test(a.href)) return false;
        if (a.href.split("#")[0] !== here) return true;
        const id = decodeURIComponent(a.hash.slice(1)); // same page: only a link to a section that exists
        return !!id && !!document.getElementById(id) && !/^(main|content|main-content|top)$/i.test(id);
      });
    const vis = links.filter(shown); const pick = vis.length >= 2 ? vis : links;
    const places = uniq(pick.map((a) => label(a.innerText || a.getAttribute("aria-label"))), [name, site]).slice(0, 8);
    const hasSearch = !!document.querySelector('input[type="search"], [role="search"] input, input[name="q"], input[placeholder*="earch" i]');

    const aboutText = about ? about.replace(/\s*[.:]?$/, about.endsWith("…") ? "" : ".") : "";
    let natural = aboutText && alnum(aboutText).startsWith(alnum(name)) && aboutText.toLowerCase().startsWith(name.toLowerCase() + " ")
      ? `**${name}**${where}${aboutText.slice(name.length)}\n`
      : `**${name}**${where}${aboutText ? `: ${aboutText}` : ""}\n`;
    if (sections.length) natural += `\n• On this page: ${sections.join(", ")}\n`;
    if (places.length) natural += `• In the menu: ${places.join(", ")}\n`;
    const lowerSec = new Set(sections.map(alnum));
    const place = places.find((x) => !lowerSec.has(alnum(x)) && !/^home$/i.test(x)) || places[0];
    const section = sections.find((x) => x !== place);
    const tries = [place, section].filter(Boolean).map((x) => `"go to ${x}"`);
    if (hasSearch) tries.push(`"search for …"`);
    natural += `\nAsk me to take you somewhere${tries.length ? `, for example ${tries.join(" or ")}` : ""}. Ask "what's on my screen?" for what is visible now.`;
    return { headline: name, visibleHeadings: sections, primaryActions: places, interactiveCount: links.length, naturalSummary: natural.trim() };
  }

  /**
   * Check if query is asking for on-screen visual scene understanding
   */
  static isScreenQuery(query: string): boolean {
    const q = query.trim().toLowerCase();
    return this.SCREEN_QUERY_PATTERNS.some((pat) => pat.test(q));
  }

  /**
   * Check if query contains relative spatial action commands ("first button", "top card")
   */
  static isSpatialAction(query: string): boolean {
    const q = query.trim().toLowerCase();
    return this.SPATIAL_COMMAND_PATTERNS.some((pat) => pat.test(q));
  }

  /**
   * Get all elements physically visible within the current browser viewport
   */
  static getVisibleElements(): VisibleElement[] {
    if (typeof window === "undefined" || typeof document === "undefined") return [];

    const vWidth = window.innerWidth || document.documentElement.clientWidth;
    const vHeight = window.innerHeight || document.documentElement.clientHeight;

    // Sample semantic and interactive candidates
    const candidates = smartQuerySelectorAll(
      "h1, h2, h3, h4, button, a[href], input, select, textarea, [role='button'], .product-row, [data-testid]"
    );

    const visible: VisibleElement[] = [];

    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
      // Skip hidden or invisible elements
      if (el.offsetParent === null && el.style.position !== "fixed") continue;

      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) < 0.1) {
        continue;
      }

      const rect = el.getBoundingClientRect();
      // Check if element intersects the viewport
      if (
        rect.bottom > 0 &&
        rect.top < vHeight &&
        rect.right > 0 &&
        rect.left < vWidth &&
        rect.width > 2 &&
        rect.height > 2
      ) {
        const text = (el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
        const tag = el.tagName.toLowerCase();
        const isClickable = tag === "button" || tag === "a" || el.getAttribute("role") === "button" || el.onclick !== null;
        const isInput = tag === "input" || tag === "select" || tag === "textarea";

        visible.push({
          element: el,
          tag,
          text: text.slice(0, 100),
          rect,
          role: el.getAttribute("role") || undefined,
          isClickable,
          isInput,
        });
      }
    }

    return visible;
  }

  /**
   * Synthesize a natural, human-sounding summary of what is physically on the screen
   */
  static describeCurrentScreen(): ScreenPerceptionSummary {
    const elements = this.getVisibleElements();

    const headings = elements
      .filter((e) => /^h[1-4]$/.test(e.tag) && e.text.length > 0)
      .map((e) => e.text);

    const actions = elements
      .filter((e) => e.isClickable && e.text.length > 0 && !headings.includes(e.text))
      .map((e) => e.text);

    const uniqueHeadings = Array.from(new Set(headings)).slice(0, 4);
    const uniqueActions = Array.from(new Set(actions)).slice(0, 6);

    const headline = uniqueHeadings[0] || (typeof document !== "undefined" ? document.title : "Current Page");

    let natural = `Looking at **${headline.replace(/[\s.:;!?]+$/, "")}**:\n`;
    if (uniqueHeadings.length > 1) {
      natural += `• Main sections: ${uniqueHeadings.slice(1).join(", ")}\n`;
    }
    if (uniqueActions.length > 0) {
      natural += `• Visible actions: ${uniqueActions.map((a) => `"${a}"`).join(", ")}\n`;
    }
    natural += `\nYou can tap any of these, ask me to click one, or ask for details.`;

    return {
      headline,
      visibleHeadings: uniqueHeadings,
      primaryActions: uniqueActions,
      interactiveCount: elements.filter((e) => e.isClickable || e.isInput).length,
      naturalSummary: natural.trim(),
    };
  }

  /**
   * Resolve spatial references (e.g. "the first button", "the top card", "the bottom button")
   */
  static resolveSpatialTarget(query: string): { element?: HTMLElement; selector?: string; reason?: string } {
    const lower = query.toLowerCase();
    const elements = this.getVisibleElements();
    const clickables = elements.filter((e) => e.isClickable && e.text.length > 0);

    if (clickables.length === 0) return {};

    // Sort by vertical position (Y coordinate top to bottom)
    clickables.sort((a, b) => a.rect.top - b.rect.top);

    let target: VisibleElement | undefined;
    let reason = "";

    if (/\b(first|top)\b/i.test(lower)) {
      target = clickables[0];
      reason = "Resolved to top/first visible interactive element";
    } else if (/\b(second|2nd)\b/i.test(lower)) {
      target = clickables[1] || clickables[0];
      reason = "Resolved to second visible interactive element";
    } else if (/\b(third|3rd)\b/i.test(lower)) {
      target = clickables[2] || clickables[1] || clickables[0];
      reason = "Resolved to third visible interactive element";
    } else if (/\b(last|bottom)\b/i.test(lower)) {
      target = clickables[clickables.length - 1];
      reason = "Resolved to bottom/last visible interactive element";
    }

    if (!target) return {};

    // Build unique selector
    let selector = "";
    if (target.element.id) {
      selector = `#${target.element.id}`;
    } else if (target.element.getAttribute("data-testid")) {
      selector = `[data-testid="${target.element.getAttribute("data-testid")}"]`;
    } else {
      const cls = Array.from(target.element.classList).find((c) => !c.startsWith("hover:"));
      selector = cls ? `${target.tag}.${cls}` : target.tag;
    }

    return {
      element: target.element,
      selector,
      reason: `${reason}: "${target.text}" (${selector})`,
    };
  }
}
