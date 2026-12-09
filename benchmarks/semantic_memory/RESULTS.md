# Semantic memory, Phase A: find a known page by meaning (2026-12-10)

What it does: when "go to X" finds no matching control and graph memory finds no page by words, the widget
compares X with the pages it knows (title, heading, link labels) using MiniLM (`Xenova/all-MiniLM-L6-v2`, 23 MB,
on this device). It uses a page only when one wins clearly, then follows the known click path from graph memory.
Opt-in: Profile panel, "Search memory by meaning" (consent `minilm-memory`). "Turn off" and profile delete
delete the vectors. "Export all data" includes them. Code: `frontend/src/lib/memory/semanticRecall.ts`.

## Offline gate (real GraphCore on GrafeoDB lite + real MiniLM, Node)
Files: `pages_queries.json` (dev), `pages_queries_holdout.json` (held-out), `GATE.md`, `FROZEN.sha256`.

| Step | Rule | Graph alone | Graph + meaning | Wrong pages |
|---|---|---|---|---|
| Dev, cutoff fixed before the run | cos >= 0.50 | 3/40 | 7/40 | 0 |
| **Gate A: FAILED** (needed +8) | | | +4 | |
| Dev, rule chosen on dev only | cos >= 0.30 and lead >= 0.10 | 3/40 | 20/40 | 1 |
| **Held-out, rule applied once: Gate A2 PASSED** (needed +6, <= 4 wrong) | cos >= 0.30, lead >= 0.10 | 0/30 | **12/30** | **3** (near misses; 0 picks on 8 no-answer queries) |

- MiniLM ranked the right page first about 29/40 times on dev, but its cosine values are low (0.1-0.5).
- Held-out wrong pages: "put money aside" -> Transfer (want Savings), "text me when money leaves" -> Transfer
  (want Alerts), "accounts for my company" -> Accounts (want Business banking).
- Query time in Node CPU: about 1.2 ms per query for embedding + scoring 7-25 pages.

## In the widget (`benchmarks/local_agent_tasks/test_semantic_recall.mjs`, `tasks_semantic.json`)
Fixture shop, Chrome built-in AI removed, LFM3 off, headless Chromium, frozen before the first run.
Not an independent sample: "special offers" and "earbuds" are also held-out queries that I scored offline.
The rule was fixed before this run, so nothing was tuned on it.

| Arm | Reach a page named differently | Stay put when nothing matches |
|---|---|---|
| Memory search off | 0/5 | 3/3 |
| Memory search on | **4/5** | 3/3 |

- Miss: "open the timepieces" (Watches). Offline, "timepieces" alone scored 0.488 for Watches. Why the widget
  did not accept it was not investigated (the explorer may not have recorded the Watches page, or the lead was < 0.10).
- Rerun on the final build (on arm): same 4/5 and 3/3. All 4 reached pages end with "Decided by: MiniLM (match by meaning)
  chose ...". Before the fix, that line said "Rule planner ... (no model)".

## Limits
- Fixture and hand-written site maps only. No real site and no phone yet.
- Only pages are indexed. Past answers, routines and page passages are not (planned, not built).
- Phase B (TurboQuant 4-bit codes) is not started: a site's pages are tens to hundreds of vectors, which float handles.
