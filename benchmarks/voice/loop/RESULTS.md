# Live voice loop: results (2026-12-22, widget 5c4c4b039e66)

Plan: `PLAN.md`, frozen before the run. Raw output: `results/`. One run, one Mac, real Chrome, synthetic speech.
Rules only: no Gemini Nano and no Smart model in the test profile. Browser voice.

| Id | Result | Pass mark | |
|---|---|---|---|
| V1 | median 1225 ms to the first sound (18 turns) | <= 1200 | FAIL by 25 ms |
| V2 | p90 1329 ms, max 1369 ms | <= 2000 | pass |
| V3 | word recall 0.935 (Daniel 1.00, Aman 0.91, Samantha 0.90) | >= 0.90 | pass |
| V4 | interruption: recall 0.967, agent stops 28 to 79 ms after the clip starts (6 of 6) | >= 0.90 | pass |
| V5 | noise at -40 dBFS (speech at -20): no turn sent in 45 s. -60 and -50: all turns sent | every level | FAIL |
| V6 | speech 12 dB lower: 18 of 18 transcribed, recall 0.90 | >= 0.90 | pass |
| V7 | a 60 ms click stopped the agent 6 of 6 times | 0 | FAIL |

Parts of V1 (medians): the level meter falls about 150 ms after speech, the fixed wait is 866 ms, Whisper takes 203 ms, the reply starts 9 ms later.
"First sound" is the `start` event of the speech engine. The real sound may come later.

## Not in the plan, found in the output
- Replies: I judge 5 of 18 as a useful answer. "How much does shipping cost?" gets "Navigated with human gaze to Shipping (#shipping)..." and not the price, which is on the page.
- "What is on this page?" goes to the "Compare plans" button (3 of 3). One wrong word breaks a click ("compare flines").

## Deviations
- V5 first ran with the replaced microphone, which skips the noise suppression of Chrome. All levels from -50 to -25 failed there (`noise.json`).
  I added the `native` part after I saw that. It uses the capture path of Chrome, and its result is in the table.
- The V4 to V7 parts ran at the same time as other parts. Do not use their timings, apart from the stop time as a rough value.

## Not tested
Real people, a real microphone, room echo from the speakers, long sentences, pauses inside a sentence, the natural voices, other computers.
