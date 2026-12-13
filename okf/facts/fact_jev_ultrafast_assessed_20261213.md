---
type: fact
layer: current
valid_from: 2026-12-13
valid_to: null
author: claude-code
trust: read from source (README, snapshot.js, questions.py, performance.md). Nothing from it was run.
---

# jev-ultrafast (browser-use, MIT): what it is and which ideas could carry over

## What it is
- github.com/browser-use/jev-ultrafast, MIT, Python, last push 2026-11-30. The README says its idea now lives in
  Browser Use as "ultrafast mode" (`Agent(task, mode='ultrafast')`). This repo stays up as the original experiment.
- It drives the user's Chrome over CDP. Each step reads the page into a numbered element table.
  It then asks a hosted TypeSafe "Jev" model for one operation and one target in a single request.
  The operations are CLICK, TYPE_TEXT, SELECT, SCROLL, WAIT, DONE and BLOCKED.
  A small hosted text model (OpenRouter) writes text only for TYPE_TEXT.
- It needs two API keys and the network. A hosted model makes the decisions. So this repo is an existing solution
  for cloud browser agents (do not rebuild it). It is not an on-device agent.
- Its own evidence: one task (Google Flights), 3 matched runs, median 9.45 s to 7.09 s. Wikipedia 2.8 s, a local hotel
  fixture 1.9 s. The README says this is not a general reliability benchmark. We did not run it.

## What we cannot take
- The hosted decision model: it breaks "runs on this device" (section 7 of the global rules) and needs keys.
- The Python and CDP code: our widget runs inside the page.

## Ideas that could carry over (from reading the code, none tested here)
1. Guard before acting: remember each target's identity and a fingerprint (role, name, value, checked, aria states,
   href, text of the nearest form, dialog or row). Compare it just before the click. Stop and re-read if it changed.
2. Wait for suggestions after typing into a combobox (at most 200 ms), then decide.
3. Send only text that is visible in the viewport (6,000 characters).
4. List each native select option as its own action with the observed option.
5. Never retry a browser action. Write the action to the log before reading the result.
6. Prompt rules in `jev_ultrafast/questions.py` that may fit our planner prompts:
   - A typed query still needs its autocomplete suggestion picked.
   - Do not toggle a control that already has the requested state.
   - Submit a populated search before you open a result.
   - DONE needs visible proof of every requirement.
   - Do not use WAIT when a useful control shows.

## Already in our code (grep of frontend/src/lib, 2026-12-13)
- Hit test before a click: `elementFromPoint` in `actionDispatcher.ts`.
- Visibility: `checkVisibility` in `pageContext.ts`.
- `isConnected` checks in `actionDispatcher.ts` and `domUtils.ts`.
- Shadow roots and iframes in `domUtils.ts`.
- No match for `WeakMap` in lib/. So idea 1 (identity plus fingerprint) may be new. A grep match is not proof either way.

## Our own measured weak spots (OKF, fixtures, one machine)
- LFM3-1.7B on the frozen 28-goal set: 16/28. Element cases 12/24. It fails by answering "none" (11 of 12 misses).
- Helper on reworded goals: held-out 3/6, dev 4/6. Chrome Nano: 18/21 task runs.

## Open
- The user said "the quality is still bad" and gave this link. Which quality (agent actions, answers, voice) is not known.
- No baseline exists for the cases this repo tests: moved, replaced, hidden or covered controls, changed nearby text,
  autocomplete arrival. Measure our agent on those first. Borrow only what fails.
- Older note `2026-10-05-competitive-analysis-jev-vs-on-device-harness.md` uses wording the user ruled out on
  2026-11-14 ("decisively beats"). Reword it to a plain description. Not done.
