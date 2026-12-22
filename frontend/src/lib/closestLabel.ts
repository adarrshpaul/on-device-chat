/**
 * Finds what the user most likely meant when speech recognition got a word wrong ("compare flines" -> "Compare plans").
 * Pure functions. The candidates always come from the live page.
 *
 * - "same": the words sound the same as exactly one label ("class time table" -> "Class timetable"). Safe to act on.
 * - "ask": one or two labels are close. The agent must ask before it acts.
 * - "none": nothing is close.
 */
export interface Closest { kind: "same" | "ask" | "none"; options: string[]; score: number }

const NOUN = /\b(?:button|link|tab|icon|section|page|menu)\b/g;
const clean = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();

/** Spelling reduced to sound, without spaces. Vowels stay, so "sign in" and "sign on" differ. */
export function soundOf(s: string): string {
  return clean(s).replace(/ /g, "")
    .replace(/ph/g, "f").replace(/gh(?=t)/g, "").replace(/ck/g, "k").replace(/c(?=[eiy])/g, "s").replace(/[cq]/g, "k")
    .replace(/z/g, "s").replace(/x/g, "ks").replace(/(.)\1+/g, "$1");
}

/** Letters that speech recognition swaps often cost less than other letters. */
const GROUPS = ["pbf", "td", "kg", "sj", "mn", "lr", "vfw", "aeiouy"];
const near = (a: string, b: string) => GROUPS.some((g) => g.includes(a) && g.includes(b));
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : near(a[i - 1], b[j - 1]) ? 0.5 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** 0..1: how alike two phrases sound. */
export function soundsLike(a: string, b: string): number {
  const x = soundOf(a), y = soundOf(b);
  if (!x || !y) return 0;
  return 1 - distance(x, y) / Math.max(x.length, y.length);
}

export const ASK_AT = 0.55;
const TIE = 0.08;

export function closestLabel(target: string, labels: string[], askAt = ASK_AT): Closest {
  const none: Closest = { kind: "none", options: [], score: 0 };
  const forms = Array.from(new Set([clean(target), clean(clean(target).replace(NOUN, " "))])).filter((f) => f.length > 2);
  if (!forms.length) return none;
  const digits = (s: string) => (s.match(/\d+/g) || []).join(",");
  const seen = new Set<string>();
  const scored = labels.filter((l) => { const k = clean(l); if (k.length < 3 || k.length > 60 || seen.has(k)) return false; seen.add(k); return digits(k) === digits(target); })
    .map((label) => ({ label, s: Math.max(...forms.map((f) => soundsLike(f, label))) }))
    .sort((a, b) => b.s - a.s);
  if (!scored.length || scored[0].s < askAt) return none;
  const same = scored.filter((x) => x.s === 1);
  if (same.length === 1) return { kind: "same", options: [same[0].label], score: 1 };
  const options = scored.filter((x) => x.s >= askAt && scored[0].s - x.s <= TIE).slice(0, 2).map((x) => x.label);
  return { kind: "ask", options, score: scored[0].s };
}

/** "Did you mean Compare plans?" / "Did you mean Save draft or Share draft?" */
export const didYouMean = (options: string[]) => `Did you mean ${options.map((o) => `"${o}"`).join(" or ")}?`;

/** Tail phrases of a sentence whose command word may be wrong too ("to recent laws", "with the shade drop button"). */
export function tailPhrases(text: string): string[] {
  const w = clean(clean(text).replace(NOUN, " ")).split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 1; i <= Math.min(3, w.length - 1); i++) out.push(w.slice(i).join(" "));
  return out;
}

/** For a sentence that is not a known command. Always asks: the verb was unclear, so nothing may run without a yes. */
export function closestInSentence(text: string, labels: string[], askAt = 0.6): Closest {
  let best: Closest = { kind: "none", options: [], score: 0 };
  for (const t of [text, ...tailPhrases(text)]) {
    if (soundOf(t).length < 5) continue;
    const r = closestLabel(t, labels, askAt);
    if (r.kind !== "none" && r.score > best.score) best = { ...r, kind: "ask" };
  }
  return best;
}
