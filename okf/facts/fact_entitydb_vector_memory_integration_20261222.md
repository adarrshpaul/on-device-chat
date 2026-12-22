---
id: fact_entitydb_vector_memory_integration_20261222
title: EntityDB integrated as the vector store for opt-in local vector memory
entity: chat-widget
layer: current
valid_from: 2026-12-22T04:30:00+05:30
valid_to: null
author: claude-code
source: user_request (https://entity-db-landing.vercel.app/ "integrate this to our chat assistant library")
tags:
  - entitydb
  - vector-memory
  - indexeddb
  - model-permission
  - bundle-size
status: built-on-branch-not-committed
---

# EntityDB as vector store for local vector memory

Branch `feat/entitydb-vector-memory` in `adarrshpaul/on-device-chat`, folder `frontend/`. Not committed, not pushed, not published.

## What EntityDB is (read from the npm tarball, version 1.0.11)
- `@babycommando/entity-db`: one 300-line JS file. IndexedDB (`idb`) plus transformers.js v2 (`@xenova/transformers`).
- Fixed database `"EntityDB"`, store `"vectors"`. `query*` calls read every record (`getAll`) and score all of them. No index.
- Declared licence Apache-2.0 in `package.json`. No LICENSE file in the tarball or the GitHub repo.
- Last push 2025-05-08, about 298 stars, one maintainer.

## Constraint that decided the design
EntityDB runs `pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2")` when the module is imported, and sets
`env.localModelPath = "/huggingface"`. So an import alone starts a model download through a second copy of transformers.js.
This breaks two rules of this library: no model download without `eo_ondevice_model_permission === "granted"`
([[fact_chat_assistant_ui_shield]]), and no second ML runtime in the bundle.
Evidence: a harness built WITHOUT the alias requested `/huggingface/Xenova/all-MiniLM-L6-v2/{tokenizer.json,tokenizer_config.json,config.json}`
on the host origin during page load (negative control, 2026-12-22). With the alias: 0 such requests.

## Decisions
1. EntityDB is a **devDependency**, bundled. Consumers' `npm install` gets no xenova v2 (`npm ls @xenova/transformers --omit=dev` is empty).
2. All three vite configs alias `@xenova/transformers` to `src/shims/xenova-transformers-shim.ts`. The shim's `pipeline()` resolves to a function that throws, so EntityDB's own text methods (`insert`, `query`) fail loudly.
3. `src/lib/vectorMemory.ts` calls only `insertManualVectors`, `queryManualVectors`, `delete`, with embeddings from this library's own MiniLM (`CompactEngine.embed`). Before it imports EntityDB it checks the shim marker and refuses if the alias is missing.
4. Opt-in: flag `eo_vector_memory = "on"`. It never loads a model. It works only while the embedder is already loaded. Turning it on calls `EscalationManager.ensureEmbedder()`, which loads MiniLM only if permission is already granted and `EO_AIRGAP` is off.
5. Records carry `ns`, `origin`, `model`. Recall uses same model and same vector length. Only the **question** is embedded; the answer is payload (question-to-question matching). `clear()` deletes only records with our `ns` + origin (also stale-model ones). Cap 1000 records per origin, oldest pruned.
6. Recall is shown on the answer (collapsed card, plain text) and passed to the model as a `<page_content data-untrusted="true">` block through a new 6th parameter of `AgentHarness.runLoop` (`recalledContext`). Reason for untrusted wrapping: a stored answer may come from a hostile page (memory poisoning).
   **First attempt failed:** a `role:"system"` entry in `conversationHistory` is dropped, because `runLoop` keeps only user/assistant turns from history (`agentHarness.ts` around line 1257). `tests/test_vector_memory_harness.mjs` proves both the drop and the new channel.
   **Which tiers read it:** Tier 0 (Nano, `promptRaw(rawPrompt)`) and Tier 3 (Gemma, `chat(msgs)`). Tiers 1, 1.5, 2 answer from page text only and ignore it; the UI card shows for all tiers.
7. After a reload, `useChat` calls `ensureEmbedder()` when memory is enabled (permission still required). Before this fix a Nano-first setup stayed inactive after every reload.
8. UI: Session History tab, panel "Local vector memory" (switch, status line with the reason when inactive, Clear memory).
9. Section 8 (TrustMRR / Startups.rip) judged not applicable: this is a feature in an existing library, not a new product. EntityDB is the existing solution; we used it, we did not rebuild it.

## Threshold measurement (2026-12-22, real MiniLM)
Model: local float32 copy of all-MiniLM-L6-v2 (`~/.cache/chroma/onnx_models`) run with `@huggingface/transformers` 4.3.0 in Node. The widget ships the quantized Xenova build, so values can differ a little. Question-only embedding.
- 10 paraphrased site questions vs the earlier question: 0.39 to 0.89, median 0.60.
- 10 unrelated pairs: -0.07 to 0.05.
- 8 same-site, different-intent pairs: 0.06 to 0.64 (cancel vs upgrade subscription 0.64; shipping to Canada vs Germany 0.61).
- Default threshold set to 0.45: 8 of 10 paraphrases pass, 3 of 8 different-intent pairs pass. 0.5 passed only 6 of 10 paraphrases.
- No threshold separates paraphrase from different intent. Small sample, not a benchmark. This is why the UI and the prompt say a match can be unrelated.

## Evidence (2026-12-22)
- `npm test` (whole chain, including new `test:memory`: 13 unit tests and 3 harness-prompt tests): all pass.
- `tests/e2e/vector_memory_browser.mjs`: 6/6, real EntityDB and IndexedDB in headless Chromium, 0 external requests, 0 `/huggingface/*`, survives reload, other EntityDB users' rows untouched, a BigUint64Array row makes recall return an error status and recover after that row is removed.
- `tests/e2e/vector_memory_ui.mjs`: 4/4 on the standalone bundle; panel Off by default; On without permission shows the reason and makes no model request.
- Bundle change: standalone +19.5 KB raw / +6.3 KB gzip; ESM +29.1 KB raw / +9.2 KB gzip. No `@xenova/transformers` import left in `dist/` (one error-message string mentions the name).
- `tsc` clean. `eslint .` has 1 error, `VegaGuideOverlay.tsx:125 prefer-const`, identical at HEAD (not from this work). It blocks `release:gate1`.

## Not verified (open)
- End-to-end run with the quantized Xenova MiniLM that the widget loads (switching On WITH permission in the UI, reload, recall). The threshold above came from a separate Node run of the float32 model, and the unit and browser tests use a hash embedder.
- A real Nano or Gemma answer that uses the recalled block. Only the prompt content is tested (spy predictor).
- Dead end: after the user clicks Dismiss on the permission banner (`declined`), no UI sets the permission again. The memory panel says so. A narrow memory-only consent was not added because the `granted` flag also enables background model prefetch. Needs a user decision.
- The `extension/` synced bundles were not rebuilt. `npm run build` runs `sync-extension.mjs`; do that in the release step.

## Known limits
- EntityDB uses one fixed IndexedDB per origin. A host page that stores binary vectors there makes the scan throw. We report `Vector store error` and recall returns nothing.
- Every recall scans all records (max 1000 of ours plus any foreign ones).

## Suggested upstream contribution (not done)
- Make `pipeline()` lazy in `entity-db` (no work at import) and add a LICENSE file. Would remove the need for the shim. Needs the user's decision before any issue or PR.
