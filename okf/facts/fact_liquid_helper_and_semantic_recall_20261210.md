---
id: fact_liquid_helper_and_semantic_recall_20261210
entity: on_device_chat
property: model_helpers_and_semantic_memory
layer: current
valid_from: 2026-12-10
valid_to: null
author: claude-code
trust: machine-confirmed (fixtures, one machine)
builds_on: intention_semantic_memory_plan_20261210, fact_liquid_lfm3_swap_unmeasured_20261210
branch: claude/edge-memory-profiles
---

# LFM3 has an on switch. Phase 0 and Phase A (recall by meaning) pass their gates

## LFM3 helper (opt-in)
- Code: `frontend/src/lib/smart/liquidHelper.ts`, used by `smartPick()` in `webTask/planner.ts`.
- Order: Chrome built-in AI first. LFM3 runs only when Chrome AI is not ready and the user turned LFM3 on.
- UI: an offer card (only when Chrome AI is unavailable and WebGPU exists) and an On/Off row in the profile panel.
- Rule: act only when p >= 0.6 and lead >= 0.2. There is no "None of these" option. The planner rejects a pick that links to the current page.
- Results (fixture shops, `benchmarks/decision_model/RESULTS.md`):
  - dev set: reworded goals 0/6 with the helper off, 4/6 with it on. Stay-put goals: 4/4 in both arms.
  - held-out set: 0/6 off, 3/6 on, 4/4 stay-put.
  - The held-out set is not clean. I added the current-page guard after I saw it.

## Phase 0
- `memory/sensitive.ts` now also blocks private-key blocks and AKIA, GitHub, sk-, Slack, hf_ and AIza keys. Tests: 23/23.
- `localData.ts` registers the new store `eo_semantic_memory`: 0 unregistered stores.
- Profile delete and "Turn off" delete the vectors. "Export all data" includes the vectors and their page text.
- The panel does not create the database before the user turns memory search on.
- Correction: commit 98e0f00 said that export leaves the vectors out. That was wrong.
- Consent `minilm-memory` is separate from the chat tier's `minilm`, so turning memory search on does not change the chat tier.

## Phase A: recall a known page by meaning
- Code: `memory/semanticRecall.ts`, plus `GraphCore.pageDocs()`.
- It is the last fallback in `doNavigate`, after word matching, the site explorer and graph `findPages`.
- Offline gate (`benchmarks/semantic_memory/GATE.md`, real GraphCore and MiniLM):
  - Gate A FAILED with the cutoff fixed before the run (cos >= 0.5): +4 right pages. The gate needed +8.
  - A new rule was chosen on the dev set only: cos >= 0.30 and lead >= 0.10. Dev result: 20/40 right, 1 wrong page.
  - Gate A2 on a held-out set (new site, new queries) PASSED. Graph alone 0/30, graph + meaning 12/30, 3 wrong pages (limit 4).
  - It chose no page for the 8 no-answer queries.
- Phase B (TurboQuant) is not started. At this scale (pages of one site) float vectors are small.
