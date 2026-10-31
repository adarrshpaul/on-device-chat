---
id: fact_liquid_lfm_on_device_decision_model_20261031
entity: vega_decision_engine
layer: current
valid_from: 2026-10-31
valid_to: null
author: claude-code
trust: machine-confirmed
supersedes_partially: fact_vega_engine_is_keyword_heuristic_20261024 (the heuristic is now only the fallback when no model is loaded)
---

# The on-device decision model is now Liquid LFM2.5-1.2B-Instruct (4-bit ONNX, WebGPU, opt-in)

The user rejected the vllm-sr Decision-2.0-Vega-27B idea (29B parameters, datacenter GPU) and asked for a quantized local model, suggesting Liquid foundation models. Branch `feat/task-121-liquid-decision` (TASK-121).

## What runs
- `frontend/src/lib/liquidDecisionModel.ts` loads `LiquidAI/LFM2.5-1.2B-Instruct-ONNX` (q4f16, about 760 MB) through transformers.js on WebGPU. It only loads after the user clicks Enable; the permission is stored in localStorage key `eo_liquid_model_permission`.
- How a decision is made: the options are lettered A–Z and the model makes one `generate(max_new_tokens=1)` call. A LogitsProcessor captures the logits, and the probabilities are a softmax over the option-letter tokens.
- Gotchas: calling `model(inputs)` directly gave biased logits on LFM2, so use `generate`. Mixing 1–9 and A–Z labels broke the 350M model; use letters only.
- **Scope:** only `routeBrowserStep` (choosing which element to act on) calls `decide(..., {useModel: true})`, with the state capped at 2,000 chars. Any model error falls back to the labelled heuristic for that step.
- `routeAgentAction`, `evaluateChoice`, `evaluateBoolean`, `checkStuckLoop` and `workflowPredictor` stay on the keyword heuristic until each one is measured with the model. Traces then say "Liquid LFM2.5-1.2B (on-device, 4-bit)" and otherwise "Keyword heuristic (no model loaded)".
- The d3-nano keyword tie-break no longer overrides the model. When the model is unsure, the user is shown its top-4 options; it does not fall back to Laya.

## Constraints found
- **WebGPU is required.** onnxruntime-web's WASM backend lacks a GatherBlockQuantized kernel for the q4 export, and the q8 WASM build is about 1.5 GB.
- `navigator.gpu` can exist with no adapter, so the code calls `requestAdapter()` before choosing.
- Without WebGPU, the UI shows the error and the keyword fallback stays (labelled).
- The standalone CDN pin was bumped from transformers.js 3.3.3 (which has no LFM2) to 4.3.0.
- **License:** LFM Open License v1.0. Commercial use is licensed only below US$10M annual revenue. The weights are fetched from Hugging Face at runtime and are not bundled. Noted in the README.

## Evidence (2026-10-31)
- **Node CPU q4, 11 hand-labelled demo goals (a sanity check, not a benchmark):**
  - 1.2B: 9/11 correct, about 1.1 s per decision;
  - 350M: 4/11.
  - Both misses: "smartwatch" was matched to the headphones, and "buy a pizza" picked an item instead of "none".
- **E2E `frontend/tests/e2e_chat_add_to_cart.mjs`** (local dev build, headless Chromium with `--enable-unsafe-webgpu`):
  - keyword fallback: FAIL, cart 0→0;
  - Liquid: PASS, cart 0→2 ("Added Mechanical Keyboard" twice).
  - The test also asserts that the widget shows "Liquid LFM2.5" as the decider. This rules out the tier switch that Enable also triggers.
- `npm run build` passes and rebuilds the extension bundles.
- **Existing `npm test`:** all suites pass.

## Other fixes in the same branch
- Candidate text now includes the row text ("Add to Cart (Mechanical Keyboard $129.99)"), and fields use their `<label>`.
- `parseRepeatCount` now understands "twice" and "three times".
- The guide overlay hides `local-reflex-fallback` directives, which removes the stray "Next Action" card.
- Hero copy no longer claims "prompts never leave the browser".

## Open
- Not deployed or published.
- The plan card still shows steps struck through before they run.
- The header tier chip says "MiniLM" while Liquid decides.
- No labelled real-site evaluation set exists yet.
