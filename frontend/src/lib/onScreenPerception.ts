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
    /\b(what products are (?:on this page|here|visible)|what items are visible)\b/i,
  ];

  private static readonly SPATIAL_COMMAND_PATTERNS = [
    /\b(?:click|tap|select|press)\s+(?:the\s+)?(first|second|third|top|bottom|last|left|right)\s+([a-z0-9\s\-]+)/i,
    /\b(?:the\s+)?(first|second|third|top|bottom|last)\s+(?:one|button|item|card|link)\b/i,
  ];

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

    let natural = `Looking at **${headline}**:\n`;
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
