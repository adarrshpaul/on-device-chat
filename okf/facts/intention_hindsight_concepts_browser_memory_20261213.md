---
type: intention
layer: current
valid_from: 2026-12-13
valid_to: null
author: claude-code
trust: design from reading source and docs, plus one measured experiment. Nothing built.
---

# Plan: Hindsight-style memory from browser parts

## What Hindsight is (README and docs, read 2026-12-13)
- github.com/hindsightai/hindsight. MIT. A Python server with PostgreSQL (pgvector, tsvector, recursive queries) and an LLM.
- It is an existing solution for server-side agent memory (do not rebuild it).
- Its benchmark claims are its own. We did not run them.
- Its ideas: banks, retain, recall, reflect, four kinds of memory, observations with evidence and a proof count,
  mental models, memory defense, small decision models.

## The user problem we solve
Some people will not run a server. They will not send their browsing to a hosted API. They still get an assistant
that learns this site and this person. The memory stays in the browser. The person can see it, export it and delete it.

## Concepts and what the browser version is
- Banks. Today: profiles (IndexedDB `eo_profiles`, one GrafeoDB per profile). Done.
- Retain. Hindsight asks an LLM to extract facts. We can store typed events that the widget already sees:
  pages, routine runs, lessons and answers. These need no model.
  Free text such as "I prefer Acme" needs rules or an opt-in model.
- World facts and experiences. Today: the Page and NAV graph, routines and lessons. Done.
- Observations. Today: a lesson has `wins`, `fails` and `lastSeen` and links to its page. That is a proof count.
  Missing: pointers to the evidence, refined text, and a record of a contradiction.
- Mental models and pages. Missing. A stored text per site and per profile, refreshed after consolidation.
  Reading it is a database read. It can export as markdown. The planner can start a visit with settled knowledge.
- Recall. Hindsight runs four searches in parallel, fuses them with reciprocal rank fusion (RRF), then reranks with a
  cross-encoder. Ours is a fallback chain: word match, explorer, graph, then MiniLM. See the measurement below.
- Reflect. An LLM reasons over memories. Browser models are small. LFM3 scored 16/28 on our frozen set. Any generated
  text needs guards and an evidence pointer.
- Memory defense. Hindsight scans each retain for secrets with 45 patterns (its claim). Ours is `memory/sensitive.ts`:
  cards, passwords, private keys, AKIA, GitHub, sk-, Slack, hf_ and AIza. We can port more patterns. The licence is MIT.
- Decision models. `hs-decide-1-flash` (0.8B, Apache-2.0) ships safetensors only. It has no ONNX file. It is not browser-ready.
  Browser alternative: MiniLM cosine to decide "this restates a known observation". Calibrate it on a held-out set.
- Multilingual. `hs-embed-1` and `hs-rerank-1` (MIT) ship int8 ONNX. Embed: 152 MB model plus 34 MB tokenizer.
  Rerank: 161 MB plus 34 MB. MiniLM int8 is 23 MB. Their 8 languages are en, es, fr, de, pt, ja, ko and zh. Hindi is not in the list.

## Measured now: does rank fusion help page recall?
- `benchmarks/semantic_memory/fusion/PREREG.md` (sha256 c8a2cfc5e317) fixed the question, the metric and the success rule before the run.
- Dev, 40 answerable queries. Right page at rank 1: graph 8, BM25 9, MiniLM 29, fusion 28. In the top 3: MiniLM 37, fusion 37.
- Held-out, 30 answerable. Rank 1: graph 5, BM25 6, MiniLM 18, fusion 18. Top 3: 27 and 27.
- The success rule (fusion at least 3 above the best single list, on both sets) FAILED. Fusion adds nothing on these queries.
- Reason: the queries use other words than the pages, on purpose. The word lists rarely hit, so they add noise only.
- Not shown: fusion on queries that share exact words with the page (names, product codes). This set has none.
- The right page is in the top 3 for 37 of 40 and 27 of 30. It is first for only 29 and 18. A reranker could close that gap. Not tested.
- RRF scores have no calibrated cutoff. Fusion cannot decide when to stay silent. Our agent acts on the result, so silence matters (Gate A2).

## Phases and gates (write each gate before its run)
1. Observations and a site page from stored data. No model and no new consent.
   - Add evidence pointers (the run or visit that made the lesson), a contradiction record and a per-site text.
   - Gate: 0 duplicate observations after 20 repeats of one lesson. After 3 wins then 2 fails the text shows both counts.
     Delete-all leaves 0 records. Export and import keep them. Existing suites still pass.
2. Time. Store a timestamp per event. Parse "last week" and "yesterday" by rule. Gate: a frozen set of 20 time questions.
3. Hybrid recall for exact words. Build a new frozen query set of at least 30 exact-word queries first.
   Gate: fusion rank 1 at least 3 above the best single list.
4. Rerank the top 3. Needs a download and the user's yes (name, source, size). Gate: rank 1 up by at least 5 on dev and
   held-out, and no new wrong pages.
5. An opt-in model writes observation text. Rules and evidence decide, the model only phrases. Gate: 0 unsupported claims
   on a frozen set of 30 cases, checked by rule and by hand.
6. Multilingual vectors. Only if people need other languages. Measure the gap first on a frozen set that includes Hindi.

## Limits
- A browser runs code only while a page is open. Consolidation runs when the widget opens or idles. It cannot run all day.
  We retired the service worker.
- The browser may evict IndexedDB under storage pressure. Export is the backup.
- Phase 1 changes the lesson schema. It needs a migration of saved profiles.

## Not done
- TrustMRR and Startups.rip checks (global rule 8) were not run. This is a feature of an existing widget, not a new product.
- A contribution idea: export a bank file that a Hindsight server can import. Not discussed with the project.

## Status 2026-12-14
- Phase 1 is built and tested on branch claude/memory-observations. It is NOT deployed.
- Core gate 17 of 17 (3 of 17 before the change). Panel gate 8 of 8 (0 of 8 before). No agent task result moved.
- The snapshot is about 11 times bigger for the same lessons. See facts/fact_memory_observations_phase1_20261214.
