/**
 * Goal -> list of typed steps. Pure functions (unit-tested in Node). A goal is handled by the web task planner
 * only when EVERY part parses; anything else goes to the existing chat pipeline unchanged.
 */
export type Intent =
  | { kind: "pay"; text: string }
  | { kind: "search"; term: string }
  | { kind: "filter"; text: string }
  | { kind: "addToCart"; product: string; pick: "named" | "cheapest" | "first" | "this"; qty: number }
  | { kind: "navigate"; target: string }
  | { kind: "create"; thing: string; name: string }
  | { kind: "type"; text: string; into: string }
  | { kind: "click"; target: string }
  | { kind: "remove"; item: string };

import { stripFillers, stripLeadingFiller } from "../speechNormalize.ts";

const NUM: Record<string, number> = { once: 1, one: 1, a: 1, an: 1, twice: 2, two: 2, three: 3, thrice: 3, four: 4, five: 5 };

function unquote(s: string): string { return s.trim().replace(/^["'“‘`](.*)["'”’`]$/s, "$1").trim(); }

/**
 * Phrases the older, tested gates own (theme switch, site tour, scroll, on-screen questions, help). The planner
 * never takes these, so those gates stay reachable.
 */
export function reservedForOtherGates(goal: string): boolean {
  const l = goal.toLowerCase().trim();
  return /\b(dark|light)\s*(mode|theme)\b|\b(theme|appearance)\b/.test(l)
    || /\b(site\s+tour|tour|show\s+me\s+around|walk\s+me\s+through|guide\s+me|explore\s+(the\s+)?(site|website|page))\b/.test(l)
    || /^(?:go|scroll|jump|move|take\s+me)\s+(?:back\s+)?(?:to\s+)?(?:the\s+)?(top|bottom|up|down|start|end)\b/.test(l)
    || /\b(what'?s|what\s+is|what\s+do\s+you\s+see|describe|summari[sz]e|read)\b.*\b(screen|page|here|this)\b/.test(l)
    || /^(?:show|tell)\s+me\s+(?:what|how|why|who|where|when)\b/.test(l)
    || /^(hi|hello|hey|help|what can you do)\b/.test(stripFillers(l));
}

/** "the From field" -> "From". Removes one trailing generic noun, and only when a word is left. */
export function stripFieldNoun(s: string): string {
  const t = s.replace(/\s+(?:text\s*)?(?:field|box|input|textbox|textarea|area)$/i, "").trim();
  return t || s;
}

export function parseStep(raw: string): Intent | null {
  const s = raw.trim().replace(/[.!]+$/, "").replace(/^(?:please|can you|could you|now)\s+/i, "").trim();
  const l = s.toLowerCase();
  if (!l) return null;
  if (/\b(pay(?:\s+for)?|place (?:my |the )?order|complete (?:my |the )?(?:purchase|order)|buy now|confirm (?:my |the )?(?:purchase|payment)|enter (?:my )?card|card details|card number|credit card|debit card|cvv|cvc|security code|expiry date|submit (?:my )?payment)\b/.test(l)) return { kind: "pay", text: s };
  const r = s.match(/^(?:remove|delete|take out|drop)\s+(?:the\s+)?(.+?)\s+(?:from|out of)\s+(?:my\s+|the\s+)?(?:shopping\s+)?(?:cart|basket|bag|trolley)$/i);
  if (r) return { kind: "remove", item: unquote(r[1]) };
  let m = s.match(/^(?:create|make|add)\s+(?:a\s+)?(?:new\s+)?(file|folder|note|item|task|project|page|document|tab|list)\s+(?:called|named|with (?:the )?name)\s+(.+)$/i);
  if (m) return { kind: "create", thing: m[1].toLowerCase(), name: unquote(m[2]) };
  m = s.match(/^(?:type|write|enter|insert|paste)\s+(.+?)\s+(?:in|into|inside)\s+(?:the\s+)?(.+)$/i);
  if (m) return { kind: "type", text: unquote(m[1]), into: stripFieldNoun(m[2].trim()) };
  m = l.match(/^(?:add|put)\s+(.*?)\s*(?:to|in|into)\s+(?:my\s+|the\s+)?(?:shopping\s+)?(?:cart|basket|bag|trolley)\b(.*)$/);
  if (m) {
    let p = (m[1] + " " + m[2]).replace(/\b(the|please)\b/g, " ").replace(/\s+/g, " ").trim();
    let qty = 1;
    const q = p.match(/\b(\d+)\s*(?:x|×|times|pcs|pieces)?\b|\b(once|twice|thrice|two|three|four|five)\b|(?:x|×)\s*(\d+)/);
    if (q) { qty = Number(q[1] || q[3]) || NUM[q[2]] || 1; p = p.replace(q[0], " ").replace(/\s+/g, " ").trim(); }
    p = p.replace(/\b(times|copies|of them|units?)\b/g, "").trim();
    let pick: "named" | "cheapest" | "first" | "this" = "named";
    if (/\b(cheapest|lowest[- ]priced?|least expensive|lowest price)\b/.test(p)) pick = "cheapest";
    else if (/^(?:the\s+)?(?:first|top)(?:\s+(?:one|result|item))?$/.test(p)) pick = "first";
    else if (/^(?:it|this|this one|that|that one|this item|this product|one)?$/.test(p)) pick = "this";
    const product = pick === "this" ? "" : p.replace(/\b(cheapest|lowest[- ]priced?|least expensive|lowest price|one|first|top|result|item)\b/g, "").replace(/\s+/g, " ").trim();
    return { kind: "addToCart", product, pick, qty: Math.max(1, Math.min(qty, 10)) };
  }
  if (/^(?:filter|show only|only show|narrow|refine|limit (?:it |results )?to|sort)\b/.test(l)) return { kind: "filter", text: s };
  m = s.match(/^(?:search(?:\s+for)?|look\s+(?:up|for))\s+(.+?)(?:\s+on\s+(?:this|the)\s+(?:site|page|store|shop))?$/i);
  if (m && !/^(?:out|where|how|what|why|the (?:button|link))\b/i.test(m[1])) return { kind: "search", term: unquote(m[1]) };
  m = s.match(/^(?:run|execute|start)\s*(?:the\s+)?(code|file|program|script|tests?|it|this|project)?$/i);
  if (m) return { kind: "click", target: /tests?/i.test(m[1] || "") ? "run tests" : "run" };
  m = s.match(/^(?:proceed|continue|go on)\s+to\s+(.+)$/i);
  if (m) return { kind: "click", target: s.replace(/^go on/i, "continue") };
  m = s.match(/^(?:click|press|tap|hit|select)\s+(?:on\s+)?(?:the\s+)?(.+?)(?:\s+(?:button|link|tab|icon))?$/i);
  if (m) return { kind: "click", target: unquote(m[1]) };
  m = s.match(/^(?:go\s+to|goto|navigate\s+to|take\s+me\s+to|open(?:\s+up)?|show\s+me|visit|switch\s+to|bring\s+up)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:page|tab|screen|file))?$/i);
  if (m) return { kind: "navigate", target: unquote(m[1]) };
  return null;
}

/** Splits "search for X and add the cheapest one to cart" into parts; null when any part is not a known step. */
export function parseGoal(rawGoal: string): Intent[] | null {
  // A spoken goal often starts with a filler ("um, add the keyboard to cart"). The planner reads the sentence without it.
  const goal = stripLeadingFiller(rawGoal);
  if (reservedForOtherGates(goal)) return null;
  const whole = parseStep(goal);
  const parts = goal.split(/\s*(?:,\s*)?\b(?:and then|then|and|after that)\b\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    const steps = parts.map(parseStep);
    if (steps.every(Boolean)) return steps as Intent[];
  }
  // A goal with "and"/"then" whose parts do not all parse is not one step either (e.g. "go to X and do Y").
  if (parts.length > 1 && whole && (whole.kind === "navigate" || whole.kind === "click")) return null;
  return whole ? [whole] : null;
}

export function describe(i: Intent): string {
  switch (i.kind) {
    case "pay": return "pay";
    case "search": return `search for "${i.term}"`;
    case "filter": return i.text;
    case "addToCart": return `add ${i.pick === "cheapest" ? "the cheapest " + (i.product || "item") : i.pick === "first" ? "the first result" : i.pick === "this" ? "this item" : i.product}${i.qty > 1 ? ` ×${i.qty}` : ""} to the cart`;
    case "navigate": return `go to ${i.target}`;
    case "create": return `create ${i.thing} "${i.name}"`;
    case "type": return `type "${i.text}" into ${i.into}`;
    case "click": return `click "${i.target}"`;
    case "remove": return `remove ${i.item} from the cart`;
  }
}

/** Re-encodes an intent as goal text (stored in routines and continuations). */
export function toText(i: Intent): string {
  switch (i.kind) {
    case "pay": return i.text;
    case "search": return `search for ${i.term}`;
    case "filter": return i.text;
    case "addToCart": return `add ${i.pick === "cheapest" ? "the cheapest " + i.product : i.pick === "first" ? "the first one" : i.pick === "this" ? "this" : i.product} to cart${i.qty > 1 ? ` ${i.qty} times` : ""}`.replace(/\s+/g, " ");
    case "navigate": return `go to ${i.target}`;
    case "create": return `create a new ${i.thing} called ${i.name}`;
    case "type": return `type "${i.text}" into ${i.into}`;
    case "click": return i.target === "run" ? "run the code" : /^(proceed|continue) to /i.test(i.target) ? i.target : `click ${i.target}`;
    case "remove": return `remove ${i.item} from my cart`;
  }
}
