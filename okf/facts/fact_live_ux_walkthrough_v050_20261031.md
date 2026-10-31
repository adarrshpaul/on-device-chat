---
id: fact_live_ux_walkthrough_v050_20261031
subject: on-device-chat-live-ux
predicate: golden-path-walkthrough-findings
valid_from: 2026-10-31T00:00:00Z
valid_to: null
confidence: 0.9
source: claude-code playwright walkthrough of agent.paulcreates.online (v0.5.0), 1440x900 + 390x844
author: claude-code
---

# Fact: Live UX walkthrough of v0.5.0. Core chat action fails, UI clips

User report (2026-10-31): "UI, feel, workflows, functionality feel broken." Checked live:

- WORKS: the page button 'Run "Add Headphones x3"' takes Cart from 0 to 3.
- BROKEN: chat "Add the Mechanical Keyboard to cart twice" leaves Cart at 3. The bot replies "select the intended action"
  while the plan card shows steps 2-3 struck through with check icons (it looks finished but nothing ran).
- A stray "Next Action" coach card (raw selector #btn-launch-workflows) floats outside the panel. It is clipped at the
  viewport edge and stays on screen in both the chat and Studio views, covering Run buttons.
- Panel content is cut off horizontally (Quick Routines chips, the hero routine card, Studio filter tabs).
- On a 390px phone the page itself scrolls sideways (Add to Cart buttons and text are cut off).
- Honesty conflict: the hero says "prompts never leave the browser", but the default voice chip is "Browser Speech (Cloud)".
  The "Vega Reflex <5ms" badge is a keyword heuristic (see fact_vega_engine_is_keyword_heuristic_20261024).
- Gemini Nano session creation fails on load (NotAllowedError: needs a user gesture).
- Too many competing ideas on the first screen: tier picker, enable banner, "6 ready", Quick Routines (5), Studio "6 active",
  coach card. Lime is used as the primary colour everywhere, so nothing reads as the main action.

Opinion: features grew faster than end-to-end checks. Unit suites pass, but no test covers "user types a goal and the page changes".
Screenshots: /private/tmp/claude-501/-Users-adarrsh-code-research-machine/422dd415-9c84-43d7-9851-8a28e935c67c/scratchpad/odc
