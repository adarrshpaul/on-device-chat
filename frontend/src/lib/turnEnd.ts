/**
 * Decides how long the voice loop waits after the user goes quiet. The words decide: "go to pricing" is a finished request,
 * "click the" is not. Pure functions, no model.
 */

/** Silence after a sentence that can stand alone. 480 ms cut 11 of 18 sentences with a 500 ms pause in two (benchmarks/voice/loop/RESULTS2.md). */
export const WAIT_FINISHED_MS = 640;
/** Silence after a sentence that clearly goes on. */
export const WAIT_UNFINISHED_MS = 1200;

/** Words that a spoken request almost never ends with. "in", "on", "up" and "this" are not here: "log in", "what is this". */
const OPEN_END = /\b(a|an|the|to|of|for|with|and|or|but|if|my|your|our|their|from|into|at|by|than|as|is|are|was|were|does|do|did|can|could|would|should|will|very|please can you|i want|i need)$/;
/** A command or question word with nothing after it. */
const ONLY_START = /^(please )?(click|press|tap|go|open|search|find|type|add|remove|tell|tell me|show|show me|summari[sz]e|compare|what|what's|how|how much|how many|where|when|why|who|which|can you|could you|i|um+|uh+|so|okay so|hey)$/;

export function looksUnfinished(text: string): boolean {
  const raw = text.trim();
  if (!raw) return true;
  if (/(\.\.\.|…|,|-|–|—)$/.test(raw)) return true;
  const t = raw.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  return ONLY_START.test(t) || OPEN_END.test(t);
}

export const waitFor = (text: string): number => (looksUnfinished(text) ? WAIT_UNFINISHED_MS : WAIT_FINISHED_MS);
