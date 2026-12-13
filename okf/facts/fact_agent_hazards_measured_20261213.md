---
type: fact
layer: current
valid_from: 2026-12-13
valid_to: null
author: claude-code
trust: machine-confirmed (local fixtures, headless Chromium, one machine, 3 repeats per task)
branch: claude/agent-hazards
builds_on: fact_jev_ultrafast_assessed_20261213
---

# The agent clicked the wrong thing when the page changed. Now it looks first.

## What we measured
- Fixtures: `benchmarks/local_agent_tasks/fixtures/hazards/`. Runner: `run_hazards.mjs`. Local pages, not real sites.
- Hazard timers start from what the agent does. They start when the user sends the goal or when the confirm card opens.
- A task passes when its `done` test is true and its `harm` test is false at the end.
- Frozen before any code change: `tasks_hazards.json` (12 tasks). `FROZEN.sha256` holds the hashes.
- Added after the first baseline: `tasks_hazards_plain.json` (4 tasks). Reason: four goals said "the From field" and
  stopped at "I can't find 'From field'" before they reached their hazard.
- Held-out set `tasks_hazards_holdout.json` (8 tasks). Written after the fix and before any run on it.

## Baseline (build d702f55cee06, rule planner, no model)
- Controls pass 12/12: Z0 plain click, Z1 layout shift, Z9 native select, Z10 checkbox already set.
- Z2 button replaced while the confirm card was open: 0/3. It clicked a node that was no longer in the page. Nothing happened.
- Z3 two buttons swapped labels while the confirm card was open: 0/3. It clicked "Send to team" when asked for "Send to me".
- Z5 modal covers the button: 0/3. It clicked through the modal.
- Z13 control appears 0.9 s late: 0/3. Answer: "I can't find". Z11p control enabled 0.9 s late: 0/3.
- Z8p prefilled field: 0/3. Result "San FranciscoZurich". The agent said "Done" and "verified".
- Z7p combobox: 0/3. It typed "Zurich", did not pick the suggestion, and said "Done".
- "the X field" wording (Z7, Z8, Z8b, Z11): 0/12 with "I can't find".
- Totals: frozen set 12/36. Plain set 3/12.

## Changes (frontend/src/lib/webTask)
- `intents.ts`: `stripFieldNoun` removes a trailing "field, box, input, textbox, textarea, area" from the type target.
- `dom.ts`: `printOf`, `sameTarget`, `refind`, `coverOf`, `describeCover`, `waitForClickable`.
- `planner.ts` `clickAndVerify`:
  - It remembers the target (label, and card text when labels repeat).
  - It hit-tests the target. A modal or bar on top stops the click, and the agent says what covers it.
  - After the confirm card it looks at the target again. If it changed, it looks once by label. If none or several fit, it does not click.
- `planner.ts` `doClick`: waits up to 1.5 s for a control that is missing or disabled, before it asks a model.
- `planner.ts` `doType`: a one-line input now replaces its value. Text areas and editors still append.
  The note names the old value that the new text replaced.
- `planner.ts` `pickSuggestion`: after typing into a combobox it waits for suggestions to settle. It picks the one whose
  name equals the typed text, or the only one. It asks the user when several fit. It leaves the text as typed when no suggestions appear.
- The idea comes from reading jev-ultrafast (MIT, an existing solution for cloud browser agents). We copied no code.
  The hosted decision model was not added.

## After (build 40373b7aa264)
- Frozen set 36/36. Plain set 12/12.
- Held-out set 21/24. H1 to H7 pass 3/3 each. H8 fails 0/3 on purpose: the control appears after 2.5 s and the wait stops at 1.5 s.
  H8 is a known limit. The wait was not tuned to it.
- Held-out cases:
  - A list that draws again.
  - Two buttons, labelled for a file and for a folder, that swap labels.
  - A cookie bar over a fixed button.
  - A combobox with a 0.6 s delay.
  - Two equal suggestions. The agent asks.
  - A prefilled email.
  - A control enabled after 1.2 s.

## Regressions (same machine, old build against new build)
- run_tasks tasks.json 11/11 and 11/11. tasks_holdout.json 12/12 and 12/12. tasks_replan.json 7/7 and 7/7.
- test_smart_mode 24, test_profiles_memory 12, test_lessons 6, test_mobile exit 0, test_mic_permission 12.
- test:voice 16, test:siri 13, test:tts 27, test:memory (17, 39, 23, 32), test:safety 24, test:task117 18, test:task114 14,
  test:universal pass.

## Limits and not measured
- The agent does not close a covering modal or bar. It stops and tells the user.
- The wait cap is 1.5 s. A control that appears later is not found.
- The tests read page state set by the fixtures. The agent's own message can say "nothing changed" when only a counter moved.
- Not measured: real sites, Chrome Nano or LFM3 paths, WebGPU.

## Deployed (2026-12-13, user approved)
- Widget 40373b7aa264 is live on paulcreates.online as Pages 0b0be21e. Showcase commit b7f45e0 (branch claude/portfolio-showcase).
- Build test before deploy: `dist/on-device-chat.min.js` is newer than every source file. `src` has no uncommitted change. The bundle holds the
  text `covered by` (part of the new stop message). It also holds "Ask for microphone permission" (the earlier mic button).
- Live test after deploy: the custom domain and `pages.dev` both serve a file with sha256 prefix 40373b7aa264 (900228 bytes).
  The page loads it with `?v=0.5.0-40373b7aa264`. The launcher "Open EdgeOperator" shows. The panel opens. The console has 0 errors.
- Not done on the live site: I ran no agent task there. The hazard results above come from local fixtures with this same file.
- The widget file has `max-age=14400`. The `?v=` value in `index.html` (no-cache) makes each browser fetch the new file.
- The route to the custom domain is still slow (Paris). This deploy does not change it. See `fact_custom_domain_slow_route_cdg_20261213`.
