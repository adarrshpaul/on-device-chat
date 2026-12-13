# Phase 1 gate: observations, evidence and a site page

Written 2026-12-14, before any Phase 1 code. The hash of this file is in `FROZEN.sha256`.
Plan: `okf/facts/intention_hindsight_concepts_browser_memory_20261213.md`.

## What Phase 1 changes
- A lesson keeps its id (`path|kind`), its note, `wins`, `fails` and `lastSeen`. The build keeps all of them.
- A lesson gains evidence: up to 10 newest entries. Each entry holds a time, an outcome, a source and a run id. Nothing else.
- A lesson gains the order of its outcomes: the current streak, the count of changes of outcome, and the time of the last change.
- The build makes the site page from the graph each time a reader asks for it. It does not store the page.
- `knows()` in the planner does not change. It still decides with `wins > fails`. The agent acts the same way.

## Fixed values
- Evidence cap per lesson: 10 (newest kept).
- Source values: `agent`, `routine`, `manual`. Any other value becomes `agent`.
- Run id: 1 to 40 characters from `A-Z a-z 0-9 _ -`. The build stores any other value as empty.
- No free text from the user or the page goes into evidence.
- Date format in texts: `YYYY-MM-DD`, UTC.

## Text templates (exact)
Let W = wins, F = fails, S = the streak length, D = the date the streak began.
1. Streak of fails, earlier wins: `Failed the last S times (since D). Before that it worked P times.`
   P = the length of the streak before it. `1 time` for 1, `N times` otherwise.
2. Streak of wins, earlier fails: `Worked the last S times (since D). Before that it failed P times.`
3. Only wins: `Worked W times. No failures.`
4. Only fails: `Failed F times. Never worked.`
5. Old lesson, no tracked outcome: `Worked W times, failed F times. Order unknown (saved before evidence was recorded).`
6. Tracked outcomes T are fewer than W + F: append ` Order known for the last T only.`
7. Both W and F above 0, a known streak, no earlier streak known: `Worked W times, failed F times. Last outcome: worked (since D).`
   The last words are `failed` when the streak is fails.

Pick order: T = 0 gives template 5. Else F = 0 gives 3, W = 0 gives 4. Else an earlier streak gives 1 or 2. Else 7.
Then append template 6 when it applies. `1 time` for 1, `N times` otherwise, in every template.

## Core gate (Node, real GrafeoDB engine): `tests/test_observations.mjs`
- C1 Evidence link. One outcome with run id `run-1` gives 1 evidence entry with time, outcome, source and run id. 1 lesson.
- C2 Cap. 100 wins of one lesson give 1 lesson, `wins` = 100, at most 10 evidence entries. The kept entries are the newest.
- C3 Order text. 3 wins then 2 fails gives exactly template 1 with S=2, P=3. Templates 2, 3, 4 and 5 each match on their own case.
- C4 Contradiction record. 3 wins then 2 fails gives 1 change and the time of the first fail. Win, fail, win, fail gives 3 changes.
- C5 Old snapshot. `tests/fixtures/old_lessons.snap` (sha256 in `FROZEN.sha256`, key: 32 bytes of 7) loads. All 3 lessons keep `wins`, `fails`
  and `lastSeen`. Each has 0 evidence and shows template 5. One new win on `reveal-menu` gives `wins` 5, still 3 lessons, 1 evidence entry,
  0 changes. The build counts no change when the earlier outcome is unknown. The text ends with `Order known for the last 1 only.`
- C6 Delete. `deleteLesson` deletes the lesson and its evidence. After the test deletes all lessons, the evidence count is 0.
- C7 Signed snapshot round trip keeps evidence, streak and changes.
- C8 No raw text. A run id such as `password: hunter2 4111 1111 1111 1111` has no effect on storage: the build stores an empty run id. No node holds `hunter2` or `4111`.
- C9 Size. Snapshot bytes after 100 repeats of one lesson are at most 1.25 times the bytes after 10 repeats.
  Also report the bytes of the old build for the same 100 repeats. No gate on that number.
- C10 Site page. `buildSitePage` returns markdown with the origin, the page count, each routine with its runs, and each lesson with its note
  and its template text. An empty graph gives the line `Nothing learned yet.` Two calls with the same input give the same text.
  The text leaves out a page title that looks like a secret. `looksSensitive` is false for the whole text.
- C11 No change in agent behaviour. `test_graph_memory_core.mjs` passes without edits. `knows()` is not edited (diff check).

## Panel gate (real widget in Chromium): `benchmarks/local_agent_tasks/test_observations_panel.mjs`
- P1 After a run that makes a lesson, the Profiles panel shows the order text and an evidence list with a date and an outcome.
- P2 The panel has a section "What I know about this site". The button "Download as markdown" gives a file that holds the lesson note.
- P3 Delete on a lesson deletes its evidence. The panel and the stored count both show 0.
- P4 A profile imported from the old fixture shows template 5 for each old lesson.

## Regressions that must still pass
`run_tasks` 11/11, holdout 12/12, replan 7/7, `run_hazards` frozen 36/36, `test_lessons` 6, `test_profiles_memory` 12,
`test_smart_mode` 24, `test_mic_permission` 12, `test:memory` (all five scripts), `test_local_data_registry`.

## What this gate cannot show
- It does not show that the agent does better on real tasks. Phase 1 changes stored data and the panel only.
- The fixtures are local pages. No real site, no Chrome Nano, no LFM3.

## Baseline rule
Run the core gate on the build before Phase 1 and report which checks fail. Mark a check that passes before the change "already true".
