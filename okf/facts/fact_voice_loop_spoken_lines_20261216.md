---
type: fact
layer: current
valid_from: 2026-12-16
valid_to: null
author: claude-code
trust: code read and tests run on 2026-12-16. Nothing is deployed. No real microphone and no Whisper timing in these tests.
branch: claude/natural-voice-flow
builds_on: fact_natural_voice_candidates_20261216.md
---

# Gap found
When the web task planner handled a spoken command, `sendMessage` returned nothing. `onUserSpoke` then returned nothing,
and the voice loop said nothing and went back to listening. The user heard silence after "add it to the cart".
The planner path (`shouldTake` and `planWithModel`) covers page actions. The model path (free chat) returns a whole string.
Token streaming does not exist in `predictText`, so the model path cannot speak sentence by sentence yet.

# Change (branch `claude/natural-voice-flow`, not deployed)
- `lib/spokenAnswer.ts` (new, pure): `spokenPlanLine`, `spokenDoneLine`, `toSpoken`, `parseSpokenAnswer`.
  Lines come from the real step descriptions and step notes of the run. There is no fixed script.
- `runWebTask(..., voice?)` calls `voice.plan` once at the start of a new task and `voice.done` once at the end.
  Typed chat passes no `voice`, so it does not change.
- `VoiceConversationManager.acknowledge(text)` says one short line during the task. It keeps the state "thinking" and does not resume listening.
  A later `speak()` waits for it, so the two lines do not cut each other.
  If the user enabled the Natural voice but it is not loaded yet, the ack stays silent. The browser voice does not say it. One voice speaks per turn.
- `askSpoken(question)` asks aloud and returns the next transcript. That transcript does not go to the model as a new request.
  A timeout, a stop, a tap on the card or `cancelQuestion()` gives null. Null never counts as yes.
- Plan approval (`onPlanApprovalRequired`) now asks aloud when the voice loop is on. Only a short exact yes counts (`parseSpokenAnswer`).
  Any no-word counts as no. A long sentence with "yes" in it is unclear. The agent asks twice, then leaves the card open for a tap.
- SafetyGate confirmations (pay, delete, send) stay tap-only by design. The agent says "This needs your tap in the chat: ..." and waits.
  Reason: a misheard "yes" must not approve a payment. This is a decision the user can change.
- Stage marks for latency: `voice:speech-end` (time of the last loud frame), `voice:silence-gate`, `voice:transcribed`, `voice:reply-ready`,
  `voice:ack-requested`, `voice:ack-audio-start`, `voice:speak-called`, `voice:audio-start`. `voiceTimeline()` lists them. They hold no text.

# Tests run (all pass)
- `npm run test:spoken`: 38 checks on the pure helper.
- `benchmarks/local_agent_tasks/test_voice_ack_flow.mjs`: 12 checks on the real manager code, with `speechSynthesis` replaced and no microphone.
- `benchmarks/local_agent_tasks/test_voice_task_lines.mjs`: 7 checks on the fixture shop. The plan line was "Okay, I'll add acme pro headphones to the cart."
  The result line was "Added Acme Pro Headphones to the cart." The cart held the item. A missing button gave "I stopped. I can't find "Frobnicate" on this page."
- Existing suites `test:tts`, `test:voice`, `test:memory` and `test:safety` pass.

# Not measured and not changed
- End-to-end time from the end of speech to the first sound. The pieces are: the 850 ms end-silence gate, Whisper, the planner, the voice.
  Only the code constants and the marks exist. Whisper timing needs its model download, which the user has not approved.
- `END_SILENCE_MS` stays at 850. Shortening it needs a real microphone test, or it cuts people off.
- Sentence streaming from the model. It needs an `onToken` path through the engine tiers.
- A full page load during a spoken task ends the voice loop with the page. The planner resumes the task, but the loop does not.
- I tested spoken plan approval only on the manager code. No test ran a real harness plan.
