/**
 * Phase 1 of the browser memory: say in plain words what the agent learned, in what order, and on what evidence.
 * Pure logic. No model, no browser API. The texts follow exact templates (benchmarks/memory_observations/PREREG.md).
 * The site page is built from the graph each time it is read. It is not stored, so it cannot go stale.
 */
import type { GraphCore, LessonRecord, EvidenceRecord } from "./graphCore.ts";
import { looksSensitive } from "./sensitive.ts";

const times = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;
export const dateOnly = (ts: number) => new Date(ts).toISOString().slice(0, 10);

/** One sentence about a lesson: counts, then the order of outcomes when it is known. */
export function describeLesson(l: LessonRecord): string {
  const W = l.wins, F = l.fails, T = l.tracked;
  if (T === 0) return `Worked ${times(W)}, failed ${times(F)}. Order unknown (saved before evidence was recorded).`;
  const since = dateOnly(l.streakSince);
  let text: string;
  if (F === 0) text = `Worked ${times(W)}. No failures.`;
  else if (W === 0) text = `Failed ${times(F)}. Never worked.`;
  else if (l.prevLen > 0) text = l.streakOk
    ? `Worked the last ${times(l.streakLen)} (since ${since}). Before that it failed ${times(l.prevLen)}.`
    : `Failed the last ${times(l.streakLen)} (since ${since}). Before that it worked ${times(l.prevLen)}.`;
  else text = `Worked ${times(W)}, failed ${times(F)}. Last outcome: ${l.streakOk ? "worked" : "failed"} (since ${since}).`;
  if (T < W + F) text += ` Order known for the last ${T} only.`;
  return text;
}

/** One line per evidence entry: date, outcome, source, run id. No free text is stored, so none is shown. */
export function describeEvidence(e: EvidenceRecord): string {
  return `${dateOnly(e.ts)} ${e.ok ? "worked" : "failed"} (${e.source}${e.runId ? `, run ${e.runId}` : ""})`;
}

const LEFT_OUT = "- (left out: looks like a secret)";

/** Replace every line that looks like a secret. Also checks pairs of lines, because the secret test can read across a line break. */
function scrub(lines: string[]): string[] {
  const out = lines.map((ln) => (looksSensitive(ln) ? LEFT_OUT : ln));
  for (let i = 0; i < 40 && looksSensitive(out.join("\n")); i++) {
    const at = out.findIndex((ln, k) => ln !== LEFT_OUT && k + 1 < out.length && looksSensitive(`${ln}\n${out[k + 1]}`));
    if (at < 0) break;
    out[at] = LEFT_OUT;
  }
  return out;
}

/** The site page: what this profile's memory holds about one site, as markdown. Same input, same text. */
export function buildSitePage(core: GraphCore, opts: { origin: string; now: number }): string {
  const st = core.stats();
  const lines: string[] = [`# What I know about ${opts.origin}`, `Made from this browser's memory on ${dateOnly(opts.now)}. It stays on your device unless you export it.`, ""];
  if (!st.pages && !st.routines && !st.lessons) {
    lines.push("Nothing learned yet.");
    return scrub(lines).join("\n") + "\n";
  }
  lines.push("## Pages", `${st.pages} ${st.pages === 1 ? "page" : "pages"} and ${st.links} ${st.links === 1 ? "link" : "links"} known.`);
  const top = core.topPages(5);
  if (top.length) { lines.push("Most visited:"); for (const p of top) lines.push(`- ${p.title || p.key} (${p.key}), ${times(p.visits)}`); }
  lines.push("");
  const routines = core.listRoutines();
  if (routines.length) {
    lines.push("## Routines");
    for (const r of routines) lines.push(`- ${r.name}: ${r.steps.length} steps, ran ${times(r.runs)} (${r.ok} ok, ${r.fail} failed)`);
    lines.push("");
  }
  const lessons = core.listLessons();
  if (lessons.length) {
    lines.push("## Lessons");
    for (const l of lessons) {
      lines.push(`- ${l.note}`, `  - Where: ${l.path} (${l.kind})`, `  - ${describeLesson(l)}`);
      const ev = core.evidenceFor(l.id);
      lines.push(`  - Evidence kept: ${ev.length}`);
      for (const e of ev) lines.push(`    - ${describeEvidence(e)}`);
    }
    lines.push("");
  }
  return scrub(lines).join("\n").replace(/\n+$/, "\n");
}
