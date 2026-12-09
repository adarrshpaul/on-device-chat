/**
 * Liquid helper: LFM3-1.7B (liquidDecisionModel.ts) as the element picker when Chrome's built-in AI is not ready.
 *
 * - Opt-in. The user turns it on once (1,088 MB download, WebGPU only). The button is the consent.
 * - The model never acts. It scores the visible control labels plus "None of these". The planner acts only when
 *   one label wins clearly (PICK_MIN_P and PICK_MIN_MARGIN), then the rules find the element, run the safety
 *   gates and verify the result. Otherwise the planner says it cannot find the control.
 * - Thresholds were fixed before the planner tasks were measured (benchmarks/decision_model/RESULTS.md).
 *   On the frozen 28-goal set, LFM3 scored 16/28 and declined instead of mis-clicking in 11 of 12 misses.
 */
import { liquidDecisionModel, LIQUID_MODEL_LABEL } from "../liquidDecisionModel";
import { grantModel, hasModelConsent, resetDecision } from "../permissions";
import { MODEL_REGISTRY } from "../modelRegistry";

export const PICK_MIN_P = 0.6;
export const PICK_MIN_MARGIN = 0.2;
const NONE = "None of these";
/**
 * Default: no "None of these" option; the confidence cutoff decides. Measured 2026-12-10 on fixture tasks: with the
 * option, LFM3 chose it for most rewordings (1/6 dev, 1/6 held-out); without it 4/6 and 3/6. localStorage
 * eo_liquid_variant = "with-none" restores the option for experiments.
 */
const WITH_NONE = (() => { try { return localStorage.getItem("eo_liquid_variant") === "with-none"; } catch { return false; } })();
const DISMISS_KEY = "eo_liquid_dismissed";

let gpuCheck: Promise<boolean> | null = null;
/** WebGPU with a real adapter (navigator.gpu can exist with none). Cached per page view. */
export function webgpuAvailable(): Promise<boolean> {
  if (!gpuCheck) {
    gpuCheck = (async () => {
      try { return Boolean(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()); } catch { return false; }
    })();
  }
  return gpuCheck;
}

export function liquidOn(): boolean { return hasModelConsent("liquid-lfm3"); }
export function liquidReady(): boolean { return liquidDecisionModel.isReady(); }
export function liquidDismissed(): boolean { try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; } }
export function dismissLiquid() { try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage blocked */ } }

/** The user pressed "Turn on": this click is the consent for the download. */
export function enableLiquid(): Promise<void> {
  grantModel("liquid-lfm3", "always", `${MODEL_REGISTRY["liquid-lfm3"].name} download`);
  return liquidDecisionModel.load();
}
/** Turn off: future page views do not load the model. The browser keeps the cached files until data is deleted. */
export function disableLiquid() { resetDecision("model:liquid-lfm3"); }

export interface LiquidPick { label: string; p: number; margin: number }

/**
 * Picks one of `labels` for `target`, or null when the model is not ready, prefers "None of these", or is not
 * clearly sure. At most 25 labels (option letters A-Z, one is "None of these").
 */
export async function liquidPick(target: string, labels: string[]): Promise<LiquidPick | null> {
  if (!liquidReady() || !liquidOn()) return null;
  const opts = labels.slice(0, 25);
  if (opts.length < 2) return null;
  const probs = await liquidDecisionModel.choose(
    `Goal: "${target}"\nPage: ${document.title}`,
    "Which control on this page matches the goal?",
    WITH_NONE ? [...opts, NONE] : opts,
  );
  const order = probs.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const best = order[0]; const margin = best.p - (order[1]?.p ?? 0);
  try { // Debug only (localStorage eo_smart_debug = "1"): same log as Smart mode, never sent anywhere.
    if (localStorage.getItem("eo_smart_debug") === "1") {
      const a = JSON.parse(sessionStorage.getItem("eo_smart_debug_log") || "[]");
      a.push({ kind: "liquid-pick", target, top: order.slice(0, 3).map((o) => [WITH_NONE && o.i === opts.length ? NONE : opts[o.i], +o.p.toFixed(3)]) });
      sessionStorage.setItem("eo_smart_debug_log", JSON.stringify(a.slice(-50)));
    }
  } catch { /* storage blocked */ }
  if ((WITH_NONE && best.i === opts.length) || best.p < PICK_MIN_P || margin < PICK_MIN_MARGIN) return null;
  return { label: opts[best.i], p: best.p, margin };
}

export const LIQUID_NAME = LIQUID_MODEL_LABEL;
