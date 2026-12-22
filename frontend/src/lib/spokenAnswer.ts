/**
 * Short spoken lines for the hands-free voice loop. Pure functions, no browser APIs.
 *
 * - spokenPlanLine: what the agent says when a task starts ("Okay, I'll search for keyboard.")
 * - spokenDoneLine: what it says when the task ends (one sentence from the last step note)
 * - parseSpokenAnswer: reads a spoken yes or no. Only short exact phrases count as yes. Anything unclear is "unclear".
 *
 * Every line is built from the steps and notes of the real run. No fixed script.
 */

export type SpokenAnswer = "yes" | "no" | "unclear";

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|alright|do it|go ahead|go for it|confirm|approve|please do|sounds good|yes please|yes do it|yes go ahead|okay do it)$/;
const NO = /\b(no|nope|nah|don'?t|do not|stop|cancel|never ?mind|wait|not yet|deny|reject|hold on)\b/;

/** "Yes", "do it" -> yes. Any no-word -> no (checked first, so "yes wait" is no). Everything else -> unclear. */
export function parseSpokenAnswer(text: string): SpokenAnswer {
  const t = text
    .toLowerCase()
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "unclear";
  if (NO.test(t)) return "no";
  if (YES.test(t)) return "yes";
  return "unclear";
}

/** One sentence for the ear: no marks, markdown, links or code. At most `max` characters, cut at a word. */
export function toSpoken(text: string, max = 140): string {
  const t = text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[`*_#>]+/g, "")
    .replace(/^[\s✓✗✔✘?•·–—-]+/u, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "";
  const first = t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t;
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : max).trim() + ".";
}

/**
 * A whole chat reply for the ear: whole sentences up to `max` characters. Leaves out what only helps the eye:
 * the source line, emoji, markdown, links, selectors and code.
 */
export function spokenReply(text: string, max = 240): string {
  const t = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\n+_From "[^\n]*_\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\(`[^`]*`\)/g, "")
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "")
    .replace(/[`*_>]+|^#+\s*/gm, "")
    .split(/\n+/)
    .map((l) => l.replace(/^[\s✓✗✔✘•·–—-]+/u, "").replace(/\s+/g, " ").replace(/\s+([.,!?])/g, "$1").trim())
    .filter(Boolean)
    .map((l) => (/[.!?…:]$/.test(l) ? l : `${l}.`))
    .join(" ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 30 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "") + ".";
}

/** `descriptions` are the planner's own step descriptions, in order. */
export function spokenPlanLine(descriptions: string[]): string {
  const d = descriptions.map((x) => toSpoken(x, 80).replace(/[.!?]+$/, "")).filter(Boolean);
  if (d.length === 0) return "";
  if (d.length === 1) return `Okay, I'll ${d[0]}.`;
  return `Okay, ${d.length} steps. First, ${d[0]}.`;
}

export interface DoneInfo {
  allOk: boolean;
  needsChoice: boolean;
  /** Note of the last step that ran, as the planner wrote it. */
  lastNote?: string;
}

export function spokenDoneLine(i: DoneInfo): string {
  const note = toSpoken(i.lastNote ?? "");
  if (/^Did you mean /.test(note)) return note;
  if (i.needsChoice) return note ? `I need you to choose. ${note}` : "I need you to choose.";
  if (i.allOk) return note || "Done.";
  return note ? `I stopped. ${note}` : "I stopped before I finished.";
}
