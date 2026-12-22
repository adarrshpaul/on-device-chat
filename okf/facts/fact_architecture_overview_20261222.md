---
id: fact_architecture_overview_20261222
entity: on_device_chat
property: architecture
layer: current
valid_from: 2026-12-22
valid_to: null
author: claude-code
trust: read from source on claude/natural-voice-flow (live widget c10de04bc446). Numbers come from the RESULTS.md files.
---

# Architecture of on-device-chat (live widget)

## Main idea
Rules act. Models only suggest. Each planner step is checked on the page.

## Route of one message (`useChat.ts` sendMessage)
1. An answer to an open question (yes or no).
2. A social message gets a short fixed reply.
3. Special commands: record, batch, game, saved workflow.
4. Web task planner (`webTask/planner.ts`), when every part of the goal parses. No model.
5. Smart mode: Gemini Nano turns free wording into the same typed steps. Guards check the output.
6. Agent harness loop (`agentHarness.ts`) with the active model tier.

## Decisions
| Decision | Reason | Code |
|---|---|---|
| Rules first, model second | Small models are not reliable enough to act alone (LFM3 16/28) | `planner.ts`, `liquidHelper.ts` |
| The model returns data, not actions | Guards can refuse bad output | `modelIntents.ts` |
| Check the page after each click | A click without an effect is a failure | `clickAndVerify` |
| Check the target again before the click | Pages change while the approval card is open | `dom.ts` printOf, coverOf, refind |
| The gate fails closed | No approval handler means no irreversible action | `permissionPolicy.ts` |
| One consent for each model | No download without the user's yes | `permissions.ts`, `modelRegistry.ts` |
| Memory for each profile, in the browser | The user can see, export and delete it | `lib/memory/` |
| Embedded widget only | A page script can only drive its own page | fact_runtime_scope_embed_widget_only_20261101 |
| No percent without calibration | The old percent values were invented | `DecisionCard.tsx` |

## Harness loop settings
- 10 steps maximum. 8 s limit for each tool. Up to 2 model samples for each step, scored by a rule check.
- 24 elements in the first prompt, 36 after a page change.
- An observation above 1,200 characters goes to `mem://`. The prompt keeps the first 400 characters.
- The loop stops after 3 failures in a row, or after repeated calls with no effect.
- A message with no action verb cannot cause a click. The agent asks first.

## Problems found in this review
1. FIXED 2026-12-22 (live, Pages f82da161). Ten decision cards had fixed `latencyMs` values, and the Gemini Nano card had one. Now a card shows a time only when the code measured it.
   The "(<5ms)" and "(<10ms)" engine labels and the "0 tokens" text on the card are gone.
2. FIXED 2026-12-22 (live, Pages f82da161). The guide sent a UI snapshot (route, hovered element, cursor position, recent routes) to `/api/vega/route` on the host site by default.
   Now it has no endpoint, sends nothing and does not track the pointer. A site owner can opt in with `vegaEdgeBridge.setEndpoint(url)`. Air-gap mode blocks it.
   Chromium run, same page: the old widget sent 3 requests, the new widget sent 0.
3. OPEN. The harness creates its plans with `autoApprove` true. So the plan approval gate does not run for them.
4. OPEN. The "Vega" and "Laya" names suggest models. The default Vega path is a keyword scorer.
5. OPEN. `README.md` says "Vega Reflex (<5ms)". No browser benchmark supports this number.
