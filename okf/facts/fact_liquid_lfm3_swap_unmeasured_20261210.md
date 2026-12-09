---
id: fact_liquid_lfm3_swap_unmeasured_20261210
entity: vega_decision_engine
property: decision_model
layer: current
valid_from: 2026-12-10
valid_to: null
author: claude-code
trust: code-checked, model not run
supersedes_partially: fact_liquid_lfm_on_device_decision_model_20261031 (model id, size, consent scope)
branch: claude/edge-memory-profiles
---

# The decision model is now LFM3-1.7B in code. It is not measured yet.

The user asked to replace LFM2.5-1.2B with LiquidAI/LFM3-1.7B.

## Changed
- `liquidDecisionModel.ts` loads `onnx-community/LFM3-1.7B-ONNX`, q4f16, WebGPU only (same as before).
- Download: 1,088 MB (HF API, 2026-12-10). LFM2.5 was 760 MB. The LiquidAI ONNX repo q4f16 is 1,383 MB.
- Consent scope is now `model:liquid-lfm3`. Grants for LFM2.5 (`model:liquid-lfm`) do not carry over.
- transformers.js 4.3.0 -> 4.3.2 in `package.json` and in the CDN pin in `modelLoader.ts`. The model card asks for 4.3.2 or later.
- `choose()` passes `enable_thinking: false`. The LFM3 template ends the prompt with an open `<think>` by default.
  With the flag the prompt ends with `<think></think>`, so the first generated token is the answer letter.

## Checked without the model
- transformers.js 4.3.2 contains the `lfm3` architecture.
- Tokenizer: A-Z are single tokens. Template output with and without the flag was checked.
- `tsc --noEmit` clean. `npm run test:memory` passes. `npm run build` passes.

## Not done
- The model was not run. The 11-goal check (LFM2.5: 9/11) and `e2e_chat_add_to_cart.mjs --model` were not rerun.
  They need the 1,088 MB download and WebGPU.
- No visible control grants `liquid-lfm3` in this branch. The tier menu was removed for Smart mode, and
  `liquid-lfm` is not in `TIER_MODEL`. Users cannot turn the model on until a control is added.
- Licence: still LFM Open License v1.0 (revenue limit). No change.
