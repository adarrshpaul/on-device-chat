---
type: fact
layer: current
valid_from: 2026-12-14
valid_to: null
author: claude-code
trust: machine-confirmed (local fixtures, real GrafeoDB engine in Node, headless Chromium, one machine). Gate frozen before the code.
branch: claude/memory-observations
builds_on: intention_hindsight_concepts_browser_memory_20261213
---

# Phase 1 of the browser memory: observations, evidence and a site page

Status: built, tested and deployed (user approved, 2026-12-14). Widget 81dc7fc692ef is live as Pages a581c284. Showcase commit 96a2a0e (branch claude/portfolio-showcase).

## What the user gets
- Each lesson now keeps the order of its outcomes. The panel says, for example, `Failed the last 2 times (since 2026-12-13). Before that it worked 3 times.`
- Each lesson links to its evidence: the newest 10 outcomes. An entry holds a date, an outcome, a source and a run id. It holds no goal text and no page text.
- The panel has a section "What I know about this site". The page comes from the stored data each time you open it. No model writes it.
  Buttons: "Download as markdown" and "Copy".
- The agent acts the same way. `knows()` still decides with `wins > fails`. Phase 1 changes stored data and the panel only.

## How the gate worked
- `benchmarks/memory_observations/PREREG.md` fixed 17 core checks and 4 panel checks. The frozen hashes are in `FROZEN.sha256` (commit a6c6b12).
- The core gate runs in Node on the real engine. `frontend/tests/test_observations.mjs`.
- The panel gate runs the real widget in Chromium. `benchmarks/local_agent_tasks/test_observations_panel.mjs`.
  I wrote the panel test before the UI and ran it on the old build. Its hash is not in `FROZEN.sha256`.
- The old-format snapshot `frontend/tests/fixtures/old_lessons.snap` came from the code before Phase 1. Lessons in it have no evidence.

## Results
| Gate | Build before Phase 1 | Phase 1 build |
|---|---|---|
| Core, 17 checks | 3 pass, 14 fail | 17 pass |
| Panel, 8 checks | 0 pass, 8 fail | 8 pass (two runs) |

- The 3 core checks that passed before Phase 1 were already true. They are: the old snapshot loads, the size ratio, and the `knows()` line stays the same.
- Regressions on the Phase 1 build (widget 81dc7fc692ef): `run_tasks` 11/11, holdout 12/12, replan 7/7.
  Hazard sets: frozen 36/36, plain 12/12, held-out 21/24. These match the numbers before Phase 1. H8 is the known limit.
  `test_lessons` 6, `test_profiles_memory` 12, `test_smart_mode` 24, `test_mic_permission` 12.
  `test:memory` (17, 39, 23, 32 and the new 17), `test:voice` 16, `test:siri` 13, `test:tts` 27, `test:safety` 24, `test:task117` 18,
  `test:task114` 14, `test:universal` pass.
- No task result moved. Phase 1 gives no measured gain on agent tasks.

## Cost: the snapshot is about 11 times bigger
Same lessons, 12 outcomes each, signed snapshot bytes:
| Lessons | Before | After | Ratio |
|---|---|---|---|
| 5 | 639 | 6646 | 10.4 |
| 20 | 2446 | 26702 | 10.9 |
| 50 | 6076 | 69408 | 11.4 |
- That is about 1.3 KB per lesson. The cap keeps it from growing with repeats: 10 repeats gave 1936 bytes and 100 repeats gave 1958 bytes.
- `learn()` writes the whole snapshot after each lesson. At 50 lessons that is a 69 KB write each time. I did not measure the time.
- A cap of 5 instead of 10 should cut the evidence part by about half. I did not try it.

## Design choices
- All new data lives inside the graph. No new IndexedDB store, so export, import, per-profile delete and delete-all cover it. `PERSONAL_IDB` keeps the same list.
- Evidence holds only: time, outcome, source (`agent`, `routine` or `manual`) and a run id (`run-` and 12 hex digits). A run id that fails the pattern becomes empty.
- The site page drops any line that `looksSensitive` flags. That test is best effort.
- Old lessons keep their counts. They show `Order unknown (saved before evidence was recorded).` The build counts no change of outcome for them until two new outcomes exist.

## Limits and not measured
- The browser test covers wins only. Only the Node test covers the order text for fails and for changes of outcome.
- One old-format fixture with 3 lessons. I tried no real saved profile.
- No real site, no Chrome Nano, no LFM3, no live site.
- No measure of the write time at 50 lessons. No test under storage pressure or eviction.
- The 11 times size growth is real. Whether it matters on a real profile is not known.
- Not done from the plan: time questions (Phase 2), exact-word recall (Phase 3) and a reranker (Phase 4).
- Also not done: a model that writes text (Phase 5) and other languages (Phase 6).

## Deployed
- Widget 81dc7fc692ef (907261 bytes) and style.css dd8917f43a1d are live. The custom domain and `pages.dev` both serve them. The page loads them with `?v=0.5.0-81dc7fc692ef`.
- The build came from the branch commit 993ba5f. The bundle is newer than every source file. It holds the Phase 1 text, the hazard fixes and the mic button.
- Live test in the built-in browser: the Profiles panel opens, the engine loads (3289 ms on the Paris route) and the panel shows "What I know about this site".
  Both buttons show. The site page text renders from stored data. The console has 0 errors.
- Not done on the live site: no agent run made a lesson, so no lesson or evidence entry showed there.
- The test opened the panel in the built-in browser. That browser now holds a Default profile and 5 page visits for paulcreates.online.
  It is not your Chrome.
