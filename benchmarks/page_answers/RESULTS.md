# Page answers: results (2026-12-22)

Widget build `1f666590b465`. Rules only: no Gemini Nano, no other model. Headless Chromium.
`ask` = the page has the answer. `none` = the page does not have it, and the reply must say so.

| Set | Old build, ask | First run, ask | Final build, ask | none, final |
|---|---|---|---|---|
| Own pages (`cases.json`, 3 new pages) | 0 of 22 | see note 1 | 22 of 22 | 3 of 3 |
| Real pages 1 (`cases_real.json`, 5 pages) | 0 of 20 | 13 of 20 | 18 of 20 | 5 of 5 |
| Real pages 2 (`cases_real3.json`, 5 pages) | 0 of 22 | **16 of 22 (73%)** | 17 of 22 | 5 of 5 |

**The number to quote for an unseen page is 16 of 22.** Only the first run on a set is unseen. The code changed after each first run.

Notes
1. The author wrote the own pages and tuned the code on them. They are not proof for real sites.
2. The old build fails each `ask` case partly on format (selector, "keyword score"). Without the format rule, the expected text
   is in the first 260 characters of its reply in 12 of 24, 5 of 20 and 5 of 22 cases.
3. `PLAN.md` does not match `FROZEN.sha256`, because the real-page section was added later. The cases and pages do match.
   The reply selector in `run.mjs` was corrected after the freeze.
4. Set 2 was frozen (`FROZEN_REAL3.sha256`) before its first run, but the plan file did not describe it before the run.
5. The saved real pages are not in git (copyright). The scripts were removed from them.

## Open failures on the final build
- Wrong answer, stated as fact (4): "When was the bridge opened?" (gives the older pontoon bridge), "Where is Uluru?",
  "Who named it Ayers Rock?", "How much extra do non-US residents pay?".
- No answer although the page has it (3): "Where does Adarrsh work?", "How much is a standard entrance pass?",
  "Do I need a vehicle reservation?".

## Voice loop, same 18 clips (`../voice/loop/results/turns-after-replies.json`)
- Useful replies, judged by the author: 15 of 18. It was 5 of 18. Two of the 15 are summaries that only list the sections.
- The 3 others are misheard words ("compare flying", "Compare Plan Spotten", "Samurai's Dispays").
- The delay did not change: median 1222 ms, 1225 ms before.

## Regression checks
25 of 25 suites pass. Agent tasks: 11 of 11, and 12 of 12 held out. Lint: the same 28 old errors.
