---
id: intention_semantic_memory_plan_20261210
entity: on_device_chat
property: semantic_memory
layer: current
valid_from: 2026-12-10
valid_to: null
author: claude-code
trust: plan (nothing built, nothing measured with MiniLM)
builds_on: gemma4-chat-agent/okf/facts/intention_turboquant_for_on_device_chat_20261210.md (untracked in the main checkout; read, not copied)
branch: claude/edge-memory-profiles
---

# Plan: long-term memory that searches by meaning (MiniLM + graph, TurboQuant later)

## Goal

The widget remembers past answers, remembered actions and (opt-in) passages from visited pages.
It finds them by meaning, not only by graph structure. All data and compute stay in the browser.

## Current state (read 2026-12-10)

- MiniLM (`Xenova/all-MiniLM-L6-v2`, 384 dimensions, mean pooling, normalised) is in `frontend/src/lib/compactEngine.ts`.
  `embed()` keeps vectors in an in-memory `Map` only. `pageQA.ts` embeds up to 160 page chunks again for each question.
- Graph memory (GrafeoDB, `frontend/src/lib/memory/`) recalls by page, path, routine and lesson. It has no vector index.
- MiniLM downloads only after the `minilm` consent (23 MB).
- `memory/sensitive.ts` `looksSensitive()` blocks card numbers and "password: x" text only.

## Corrections to the proposal

1. **"8 times as many memories" is true for the vector only.** A 4-bit code is 196 bytes and float32 is 1,536 bytes.
   But an exact rerank needs the text (to embed it again) or a second vector. An 800-character passage is
   larger than its code. Report total bytes per item (text + code + metadata), measured. Expect about 2x, not 8x.
2. **Two different metrics.** (a) Fidelity: recall@10 of compressed search against float32 search.
   (b) Usefulness: does semantic recall find the right memory for a real question, compared with graph-only recall?
   The tqsearch 0.993 is (a) with bge-small on the user's files. It says nothing about (b), and nothing about MiniLM.
3. **Code parity needs a shared rotation.** NumPy random numbers and QR cannot be reproduced in TypeScript.
   Generate the 384x384 rotation and the 16-value codebook once from `turboquant.py`. Ship them as a fixed
   asset (about 590 KB as float32). Or use one small seeded generator in both languages. Count the asset size.
4. **Scale.** Brute-force float32 search over 5,000 items is about 7.7 MB of vectors and is fast enough.
   Compression matters at tens of thousands of items or on phones. Phase B can be dropped if Phase A numbers show no need.

## Phases and gates

### Phase 0: safe storage (before the widget stores anything)

- Add key formats to `looksSensitive()`: AKIA, ghp_/github_pat_, sk-, xox, hf_, AIza, PEM private-key blocks.
  Done = one unit test per format passes, and the old 12 profile tests still pass.
- New IndexedDB store per profile (`eo_semantic_memory`). Register it in `memory/localData.ts`.
  Done = `test_local_data_registry` reports 0 unregistered stores. Export, import and delete-all include it.
- Page passages are opt-in (off by default). Past answers and remembered actions follow the profile setting.
- No `minilm` consent: no semantic memory. The widget says "Search by meaning is off" and uses graph recall.

### Phase A: semantic memory with float vectors (measure usefulness first)

- Items: past answers (question + answer), routines and lessons (goal text), opt-in page passages.
  Chunks are at most about 200 words (MiniLM reads about 256 tokens).
- Each record: text, vector, kind, profile, origin, time, `model_id`, `dims`, `quantizer: "none"`.
- Recall: cosine over all vectors of the profile, top k, then add graph neighbours of the hits.
- Evaluation set (b): labelled question -> memory pairs from fixture and real-site sessions.
  Freeze it (sha256 in `FROZEN.sha256`) before any tuning. Keep a held-out part.
- Gate A: graph + semantic finds the labelled memory in the top 5 more often than graph alone.
  This must be true on the frozen set and on the held-out set. Report p50/p95 query time on this Mac, labelled "M-series laptop, Chromium".

### Phase B: TurboQuant codes (only if Phase A passes and scale needs it)

- TypeScript port of `turboquant.py`, variant `mse`, 4 bits. Bit-plane packing, 196 bytes per vector.
- Parity: the TS port gives the same codes as `turboquant.py` for the same input and the shipped rotation.
- Fidelity (a) with MiniLM: rerun the tqsearch bench (the same ~5,000-chunk corpus) with MiniLM vectors.
  Gate: recall@10 with exact rerank of the top 50 is at least 0.99. Do not quote bge-small numbers as MiniLM numbers.
- Rerank, measure both: (1) embed the 50 texts again (latency), (2) keep an int8 copy (384 bytes, no model call).
- Gate B: fidelity gate passes, usefulness (b) does not drop compared with Phase A, query p95 stays in the Phase A budget.
- Store `quantizer: "tq-mse4-v1"` with each code. A change of model or rotation re-encodes from the stored text.

### Phase C: user control and release

- "What I learned" shows stored items by group. Each item can be deleted. Export includes them.
- All earlier suites pass (frozen, held-out, replan, profiles, lessons, Smart mode, real sites, `test:memory`).
- No deploy and no npm publish without the user's yes.

## Limits

- No speed claim against an optimised float32 index. tqsearch did not measure one.
- Mobile numbers, if any, come from Chromium emulation unless we test on a real phone. Say which.
- Passages from visited pages are a new privacy surface. Keep them opt-in, per profile, and deletable.

## Status (2026-12-10, later the same day)
- Phase 0: done. Key formats added to `looksSensitive()`. `localData.ts` registers the store `eo_semantic_memory`. Consent `minilm-memory` is separate.
- Phase A: built for pages only, as the last fallback of "go to X".
  - Gate A FAILED at the cutoff fixed before the run.
  - Gate A2 PASSED on a held-out set with a rule chosen on dev: 0/30 -> 12/30, 3 wrong pages.
  - In the widget, pages reached by meaning: 0/5 off, 4/5 on. Stay-put goals: 3/3 in both arms.
  - See `benchmarks/semantic_memory/RESULTS.md`.
- Not built yet: past answers, routines and page passages as memory items. Phase B (TurboQuant). Phase C list and delete per item.
