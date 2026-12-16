---
type: fact
layer: current
valid_from: 2026-12-16
valid_to: null
author: claude-code
trust: code read and tests run on 2026-12-16. The live widget (81dc7fc692ef) still has both bugs. Nothing is deployed.
branch: claude/natural-voice-flow
builds_on: fact_voice_loop_spoken_lines_20261216.md
---

# What the user saw (reported by the peer session, from the user's screenshot)
The user said "Ah, hello." by voice. The widget ran "Agent Harness ReAct Loop" for 73307 ms in 5 steps and clicked a heading.
The reply spoke about "the user" in the third person. The card showed "+50% margin", "Agent 100%",
"Zero Hallucination Shield: Verified" and "P(true) = 1".

# Root causes (read in code)
1. The greeting checks (`escalationManager.ts` and `webTask/intents.ts` `reservedForOtherGates`) matched only at the start of the text.
   "Ah," is not a greeting word, so "Ah, hello." went to the agent loop. The model chose a click. No code stopped a click for a message with no request in it.
2. The harness built its card from the share of steps without an error: confidence = share, margin = share - 0.5, shield probability = share, verified = share > 0.6.
   Nothing checked the result of the goal. The ensemble code used fixed 0.99, 0.03 and 0.96 and a "Logical navigation path verified" line with no check.
   Seven shields in `escalationManager.ts` and one in the macro path set `verified: true` and `probability: 1.0` as fixed values.
3. Found while fixing: the ensemble counted two votes that were not model votes.
   When Gemini Nano was not ready, a "System 2 Verifier" copied Laya's pick. When the embedding model was not loaded, "MiniLM" voted for the first candidate.
   Both raised the "agreement" figure.

# Changes (branch `claude/natural-voice-flow`)
- `lib/speechNormalize.ts` (new, pure): `stripFillers`, `socialKind`, `socialReply`, `hasActionRequest`, `secondPerson`.
- Social messages (greeting, thanks, how are you, who are you, bye, bare "okay") get a short reply in `sendMessage`. They never reach the agent loop.
  A message that starts with a filler and holds a request ("um, click the Frobnicate button") is not social and goes on as before.
- The harness now stops before a click, type, navigate, select or submit when the goal has no action verb. It returns a question and an `offer`:
  "I was about to click "X", but your message did not ask me to do anything. Do you want me to?"
  `useChat` keeps the offer. A spoken or typed yes runs that exact action through `executeTool` (the SafetyGate hooks still run). A no drops it.
- The harness prompt now says: reply in the second person, never write "the user", do not act unless asked. Replies also pass through `secondPerson`.
- Both existing greeting regexes now read the text after `stripFillers`.
- `parseGoal` drops a leading filler before it reads a goal (`stripLeadingFiller`). "um, go to projects" gives the same plan as "go to projects". Before this, a spoken goal with a filler skipped the planner and went to the older click-decision path.
- The decision card shows no percent, margin chip, "P(true)" or shield. It shows `measured` facts in plain words, for example
  "5 of 5 ran without an error" and "Result checked against your goal: no". Ranking scores read "score 0.99" with a tooltip.
  The percent and margin appear only if `calibrated` is true. No code sets it, so they never appear today.
- `hallucinationShield` is gone from the type and from all code. Vega, Laya and the ensemble now report "Target found on the page: yes/no".
- The ensemble counts only real model votes and its title reads "Ensemble of N models (K agreed on the pick)".
- Other places that showed a score as a percent now show a plain score.
  - The vote rows and the header of the ensemble box in the card. The header reads "Ensemble of 2 models" and "2 of 2 agreed on the pick". The count comes from the real votes.
  - The choice buttons in `UISpecRenderer`.
  - The Vega guide overlay. It shows "score 0.87" in place of "87% conf".
  - The Vega bridge reasoning text.
  - The engram recall line. It shows "keyword match score 0.60". The old figure was keyword overlap divided by 15, shown as "% confidence".
- Vega and Laya yes/no explanations say "score for true" and "not checked against real outcomes". Their old wording said "Calibrated P(true)".

# Tests (all pass unless noted)
- `npm run test:social`: 55 checks (fillers, social kinds, action verbs, second person).
- `npm run test:honesty`: 9 checks, including a scan that fails if a fake label, a fixed probability or a score-as-percent pattern returns.
- `benchmarks/local_agent_tasks/test_harness_no_click_without_request.mjs`: real harness, stub model that always clicks. "Ah, hello." gives 0 clicks and a question. "click the blue button" clicks. A yes runs the offered click.
- `benchmarks/local_agent_tasks/test_decision_card_honesty.mjs`: real card in Chromium, 10 checks (adds the vote rows and the ensemble header).
- `benchmarks/local_agent_tasks/test_social_messages.mjs`: real widget, 7 phrases, 29 checks. Each phrase gets the short reply and no agent text. The page gets no click, and its URL, scroll and cart stay the same. The reply comes in under 3 s. A request with a filler goes to the planner.
  The first run of this test failed 22 checks. All 22 were test bugs. The widget text gets shorter after a send, and the widget's own Send button receives a click. I fixed the test and did not change the widget for those.
- `tests/test_web_task_intents.mjs`: 46 checks (7 new, for leading fillers).
- Full regression on the final build: 31 steps, all exit 0. Planner and hazard pass counts equal the earlier baseline. The hazards file has 21 pass and 3 fail in both runs.
- A regression found on the way: my first import of `speechNormalize` had no `.ts` extension. Plain Node could not load `webTask/intents.ts` any more, and `test:memory` exited 1. All imports of the two new modules now end in `.ts`, as in `safetyGate.ts`.
- `tsc` note: `tsc -p .` checks nothing in this repo because the root config has `files: []`. Use `tsc --noEmit -p tsconfig.app.json`.
  My earlier "type-check passes" lines on 2026-12-16 used the empty config. I re-ran the real one after finding this. It passes.

# Limits
- I tested the harness guard and the second-person rule with a stub model, not a real one. A real model may still word a reply badly. `secondPerson` rewrites the common cases only.
- `confidence` numbers still exist in the data as ranking scores. They never show as percent.
- Other decision sources (Vega and Laya engines) still compute scores. The card shows them as "score x.xx" and no longer says calibrated.
