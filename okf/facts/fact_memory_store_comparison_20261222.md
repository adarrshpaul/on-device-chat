---
id: fact_memory_store_comparison_20261222
entity: on_device_chat
property: semantic_memory
layer: current
valid_from: 2026-12-22
valid_to: null
author: claude-code
trust: read from source, plus one timing run. The recommendation is not approved by the user yet.
builds_on: intention_semantic_memory_plan_20261210, fact_entitydb_vector_memory_integration_20261222 (branch feat/entitydb-vector-memory)
---

# Live memory, EntityDB branch and TurboQuant proposal compared

## What each one is
- Live (`memory/semanticRecall.ts`, store `eo_semantic_memory`): finds a known PAGE by meaning for "go to X". Float vectors, per profile.
- EntityDB branch (d345c4f, `vectorMemory.ts`): finds past CHAT TURNS by meaning. It gives them to the model and shows a card.
- TurboQuant (proposal): a smaller vector format. It is not a memory feature. No TypeScript code exists.

## Findings
- Live and EntityDB use the same embedder (MiniLM, 384 dimensions). Both scan all vectors. EntityDB has no index.
- Chat-turn recall is new. The live plan lists "past answers" as not built.
- The EntityDB branch does not fit the live privacy code:
  - It has no `looksSensitive()` check. A question that contains a password can be stored.
  - It has no profile id. Profile delete does not delete its records.
  - Database `EntityDB` is not in `PERSONAL_IDB`. Export and "delete all" miss it. The registry test cannot see it.
  - It needs the flag `eo_ondevice_model_permission`. Live code only reads that flag as a legacy value. No live code sets it.
    So a new user cannot activate this memory without a change to the consent code.
- A trial merge has conflicts in `package.json`, `ChatWidget.tsx`, `useChat.ts` and `okf/log.md`.
- I timed score and sort only, in Node on this Mac, with random vectors.
  The p50 is 0.33 ms for 1,000 items. The p50 is 1.80 ms for 5,000 items.
  Float vectors use 1.54 MB and 7.68 MB. The branch has a cap of 1,000 items. TurboQuant has no need to solve at this size.

## Recommendation
1. Keep the live store. Add chat turns to it as a second kind of item.
2. Port from the EntityDB branch: question-only embedding, the untrusted prompt block, `recalledContext`, the recall card, the cap, the tests.
3. Do not add the EntityDB package or the `@xenova/transformers` shim.
4. Do not start TurboQuant. Look again at tens of thousands of items.

## Not known
- Usefulness of chat-turn recall. The 0.45 threshold comes from 28 question pairs and lets 3 of 8 different-intent pairs pass.
  Write a frozen question set and a gate before the build.
- No real Nano or Gemma answer with the recalled block was tested.
