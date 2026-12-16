---
id: fact_greeting_misroute_and_badges_20261216
entity: on_device_chat
property: intent_routing_and_decision_badges
layer: current
valid_from: 2026-12-16
valid_to: null
author: claude-code
trust: code-read (branch claude/memory-observations, live widget 81dc7fc692ef); not fixed yet
---

# A spoken greeting with a filler word starts the agent loop. The decision badges show no real confidence.

- Seen by the user on paulcreates.online: the speech "Ah, hello." started "Agent Harness ReAct Loop", 5 steps, 73 s. The reply said that the agent clicked the heading and completed the task.
- Cause 1: the greeting checks (`escalationManager.ts:1108`, `webTask/intents.ts:31`) match only text that starts with hi, hello or hey. A filler word from speech ("Ah,") stops the match.
- Cause 2: `agentHarness.ts` (about lines 1419-1436) shows the share of steps without an error as "confidence", "margin" (share - 0.5) and "P(true)". It says "Zero Hallucination Shield: Verified" when the share is more than 0.6. `ensembleDecision.ts` uses fixed probabilities (0.99, 0.03, 0.96). No value checks if the goal of the user was met. This breaks rule §7 (no fake confidence labels).
- Owner: session local_43c87b11 (branch with the live code). I sent both bugs to it on 2026-12-16. The same message had the request of the user for a natural, low-latency voice and a question before each action.
