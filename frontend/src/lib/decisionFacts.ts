/**
 * Plain facts for the decision card. Each one is something the code measured or did.
 * A fact never says "verified" unless the result of the user's goal was checked. No code does that today.
 * Scores such as 0.98 are ranking numbers, not probabilities. The card shows them only if `calibrated` is true.
 */
import type { MeasuredFact } from "./types";

/** "5 of 5 ran without an error". Counts tool calls whose result did not look like an error. */
export function stepsFact(total: number, errorFree: number): MeasuredFact {
  return { label: "Steps", value: `${errorFree} of ${total} ran without an error`, ok: errorFree === total };
}

/** For a finished agent run. It says plainly that the result was not checked against the goal. */
export function executionFacts(total: number, errorFree: number): MeasuredFact[] {
  return [stepsFact(total, errorFree), { label: "Result checked against your goal", value: "no" }];
}

export function executionExplanation(total: number, errorFree: number): string {
  return `${errorFree} of ${total} steps ran without an error. I did not check that this reached your goal.`;
}

/** Result of a live lookup of the chosen target. */
export function targetFact(isFound: boolean, isVisible: boolean, selector?: string): MeasuredFact {
  const value = !isFound ? "no" : isVisible ? "yes, on screen" : "yes, but off screen";
  return { label: "Target found on the page", value: selector ? `${value} (${selector.slice(0, 60)})` : value, ok: isFound && isVisible };
}

/** A count the code read from the page, for example form fields or landmarks. */
export function countFact(label: string, n: number): MeasuredFact {
  return { label, value: String(n), ok: n > 0 };
}
