# Decision model: LFM3-1.7B vs LFM2.5-1.2B (2026-12-10)

Frozen set: `cases.json` (28 goals) over `pages.json` (6 pages from the demo page and the fixture shops/IDE),
sha256 in `FROZEN.sha256`, written before either model ran. 24 cases have a correct element; 4 have none
("order a pizza", "book a flight to Paris", "open a wireless mouse", "deploy to production").
Prompt: the `routeBrowserStep` format (goal, "Which shortlisted element should be targeted?", up to 18
elements + "None of the above"). Code: the widget's own `LiquidDecisionModel.choose()`.
Runtime: Chromium (Playwright, headless) with WebGPU, Apple M-series GPU (metal-3), q4f16, transformers.js 4.3.2
from the Vite dev server. One unscored warm-up call per run. Run: `node run_eval.mjs <modelId> <profileDir> <out.json>`.

| Model | Correct target | Element cases | "None" cases | Wrong when it failed | Op. question | Time per target choice p50 / max |
|---|---|---|---|---|---|---|
| LFM3-1.7B (onnx-community, 1,088 MB) | **16/28** | 12/24 | 4/4 | 11 said "none", 1 wrong element | 20/24 | 306 / 831 ms |
| LFM2.5-1.2B (LiquidAI, 760 MB) | 13/28 | 12/24 | 1/4 | 1 said "none", 14 wrong element | 19/24 | 210 / 584 ms |

## What this shows
- On cases with a real target both models get 12/24. LFM3's lead comes from saying "none" correctly.
- LFM3 fails safe: when wrong it mostly declines (11 of 12 failures). LFM2.5 mostly picks a wrong element
  (14 of 15 failures), which would click the wrong thing.
- LFM3 is about 1.5x slower per choice and a 43% larger download.
- Neither model is reliable enough to act alone (57% and 46%).
- The old "9/11" (2026-10-31, Node CPU q4) used a set that was never saved. It is not comparable with these numbers.

## End-to-end `frontend/tests/e2e_chat_add_to_cart.mjs`
- `--model` with LFM3: cart 0 -> 2, but the model did not decide (`decided by Liquid: false`). FAIL by the
  test's own rule. Fallback run: PASS, cart 0 -> 2.
- Reason: on this branch the rule planner handles "add X to cart" itself and never calls `routeBrowserStep`.
  This test no longer measures the model.

## Limits
- One machine, one run each, headless Chromium. No phone, no other GPU.
- Candidate text comes from `collect.mjs` (row text added like the widget does), not from the widget's own collector.
- 28 cases on fixture pages only. Small set: a 3-case difference is within noise.
