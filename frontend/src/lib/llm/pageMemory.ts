/**
 * Page memory for the small language models: read a page once, then answer many questions from that point.
 * It can also draft words from the page text and let the model check them. Leave that off: with our short answers it was slower
 * (benchmarks/page_memory/RESULTS.md). The chat uses it through pageReader.ts.
 *
 * Qwen3.5 and LFM3 keep rolling state (convolution, recurrent) next to the key-value cache. Such state cannot be cut back after a wrong draft.
 * So no state is ever changed in place: each step makes a new one, and a step back is the use of the older one.
 * The ideas (prefix reuse, drafts without a second model, a width that follows acceptance) are in NeuralSplice (Apache-2.0). This code is our own.
 */
export interface TensorLike { dims: number[]; data: ArrayLike<number>; dispose?: () => void }
export type State = { past: Record<string, any>; len: number };
/** One forward pass: new token ids on top of a state. Returns the best next token at the last `keep` places, and the new state. */
export type Step = (ids: number[], from: State | null, keep: number) => Promise<{ best: number[]; state: State }>;
export const freeState = (s: State | null) => { if (s) for (const t of Object.values(s.past)) t?.dispose?.(); };

/** The step function of a transformers.js causal model with GPU state. */
export function stepOf(t: any, lm: any): Step {
  return async (ids, from, keep) => {
    const len = (from?.len ?? 0) + ids.length;
    const big = (a: number[]) => BigInt64Array.from(a.map(BigInt));
    const out = await lm.forward({
      input_ids: new t.Tensor("int64", big(ids), [1, ids.length]), attention_mask: new t.Tensor("int64", new BigInt64Array(len).fill(1n), [1, len]),
      num_logits_to_keep: new t.Tensor("int64", [BigInt(keep)], []), ...(from ? { past_key_values: from.past } : {}),
    });
    const [, n, vocab] = out.logits.dims; const v = (out.logits.type === "float32" ? out.logits : out.logits.to("float32")).data as Float32Array; const best: number[] = [];
    for (let i = n - Math.min(keep, n); i < n; i++) { let b = 0, m = -Infinity; for (let j = 0, o = i * vocab; j < vocab; j++) if (v[o + j] > m) { m = v[o + j]; b = j; } best.push(b); }
    const past: Record<string, any> = {}; for (const [k, x] of Object.entries(out)) if (k.startsWith("present")) past[k.replace(/^present_/, "past_").replace(/^present\./, "past_key_values.")] = x;
    return { best, state: { past, len } };
  };
}
/** Reads the ids in pieces, so that the page stays responsive between them. */
export async function readIn(step: Step, ids: number[], from: State | null = null, piece = 512, stop?: () => boolean): Promise<State | null> {
  let s = from;
  for (let i = 0; i < ids.length; i += piece) { const next = (await step(ids.slice(i, i + piece), s, 1)).state; if (s !== from) freeState(s); s = next; if (stop?.()) { freeState(s); return null; } }
  return s;
}
/** The words that followed the last same five or four tokens in the source. Shorter matches guess wrong too often to pay for the step back. */
export function draftFrom(source: number[], done: number[], width: number): number[] {
  for (const n of [5, 4]) {
    if (done.length < n) continue; const tail = done.slice(-n);
    for (let i = source.length - n - 1; i >= 0; i--) if (tail.every((x, k) => source[i + k] === x)) return source.slice(i + n, i + n + width);
  }
  return [];
}
export interface Told { ids: number[]; passes: number; drafted: number; accepted: number }
/** Greedy answer. With a source, it checks drafts from it. The result is the same as without, apart from rounding on the GPU. */
export async function tell(step: Step, from: State, ask: number[], end: Set<number>, max: number, source: number[] | null, onToken?: (id: number) => void): Promise<Told> {
  const ids: number[] = []; let passes = 1, drafted = 0, accepted = 0, width = 4, rest = 0;
  const first = await step(ask, from, 1); let s = first.state, next = first.best[0];
  const add = (id: number) => { ids.push(id); onToken?.(id); return end.has(id) || ids.length >= max; };
  try {
    if (add(next)) return { ids, passes, drafted, accepted };
    for (;;) {
      const d = source && rest-- <= 0 ? draftFrom(source, ids, Math.min(width, max - ids.length)) : [];
      const r = await step([next, ...d], s, d.length + 1); passes++; drafted += d.length;
      let ok = 0; while (ok < d.length && d[ok] === r.best[ok]) ok++;
      accepted += ok;
      for (let i = 0; i <= ok; i++) if (add(r.best[i])) { freeState(r.state); return { ids, passes, drafted, accepted }; }
      if (ok === d.length) { freeState(s); s = r.state; if (d.length) width = Math.min(12, width * 2); }
      else {
        // Step back: the new state holds wrong words. Use the older state and read only the right ones again.
        freeState(r.state); const again = await step([next, ...d.slice(0, ok)], s, 1); passes++; freeState(s); s = again.state;
        width = Math.max(2, ok); if (!ok) rest = 3;
      }
      next = r.best[ok];
    }
  } finally { freeState(s); }
}
