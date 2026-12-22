---
type: fact
layer: current
valid_from: 2026-12-22
author: claude-code
sources: [benchmarks/voice/loop/RESULTS2.md, benchmarks/model_candidates/QWEN_VS_LFM3.md]
---
# New listening, Kokoro in voice mode, and Qwen3.5-0.8B

## Decisions
- Listening on the device uses Silero (speech or not) and Whisper base. `turnGate.ts` decides when a turn ends. `turnEnd.ts` holds the waits.
- Voice mode with "On this device" turns Kokoro on (user request, 2026-12-22). One card shows both sizes. "Turn off" in the Profile panel is remembered.
- `anyWord.ts` lets Kokoro say words that are not in the word list. Before, 90 of 245 saved replies went to the browser voice.
  A name can sound wrong ("Pune" was heard as "Poon").
- Model loads run one after the other (`oneLoadAtATime`). Two loads at the same time crashed the runtime.

## Qwen3.5-0.8B
- It answers more page questions than LFM3 at half the time and half the download. It also states wrong facts. LFM3 did not.
- Do not use Qwen3.5-0.8B to choose buttons: 16 of 28 choices were a wrong button.
- Proposal, not built: use Qwen only when the rules find no answer, and show an answer only when its facts are in the page text.

## Open
- The delay with Kokoro is 1018 ms. The target is 800 ms.
- No test used a real person, a real microphone or loudspeakers.
- `test_natural_voice_kokoro.mjs` was edited for the new word rule. It was not run again.
- On the portfolio page the first reply starts after 2.4 s (local 2374 ms, live 2447 ms, one run each). The first sentence there is long, and Kokoro makes the whole sentence before it plays.
- Not pushed.

## Deployed (2026-12-22, the user said "Deploy it")
- Widget 425589f7cbf7 is live on paulcreates.online as Pages 3d150bfd. The widget before it was 5c4c4b039e66.
- Live check: the card shows 628 MB, voice mode listens after 36 s (from the click, with some files cached), Kokoro speaks, no page error.
- The release gate extension tests did not run for this deploy.

# Update: the slow first reply (2026-12-22)

Commit 3d04a2c cuts a long sentence at a natural break. On a local copy of the portfolio page, the first sound came after about 1.1 seconds (up to 2.4 seconds before). This is not live. No person has rated the sound of the cut.
