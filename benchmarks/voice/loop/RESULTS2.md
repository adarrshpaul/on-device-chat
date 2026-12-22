# Voice loop after the new listening part and the Kokoro voice (2026-12-22)

Real Chrome, Apple M-series, 18 synthetic voice clips (Indian, British, US), rules only. Pass marks: `PLAN2.md`, written first.

| Mark | Before | Now | Result |
|---|---|---|---|
| L1 median delay, 800 ms or less | 1222 ms | 718 ms browser voice, 1018 ms Kokoro | Pass with the browser voice, FAIL with Kokoro |
| L2 useful replies, 15 of 18 or more | 15 | 16 (my count; one more depends on the reader) | Pass |
| L3 word recall, 0.935 or more | 0.935 | 0.956 | Pass |
| L4 interruption, 0.90 of the words | 0.97 | 1.00, 6 of 6, Kokoro speaking | Pass |
| L5 steady noise at -50, -40, -35, -30 dBFS | nothing sent | all sent within 0.74 s (also -25) | Pass |
| L6 quiet speech, 17 of 18 | 18 | 18 | Pass |
| L7 a click stops the agent | 6 of 6 | 0 of 6 | Pass |
| L8 a 500 ms pause stays in one turn, 14 of 18 | not measured | 18 (words also right: 14 and 16 in two runs) | Pass |
| L9 words on the screen before the turn is sent, 16 of 18 | 0 | 18 | Pass |
| L10 noise only, 10 s | not measured | 0 turns | Pass |

- The wait is 640 ms. With 480 ms the delay was 575 ms, but only 8 of 18 sentences with a pause stayed whole.
- Kokoro adds about 300 ms: the time to make the first sentence. The slowest first sound was 1368 ms (a long first sentence).
- Between sentences: planned pause 60 ms. 15 of 18 pauses were 56 to 63 ms, 3 were 207 to 396 ms (short sentence, then a long one).
- First use with no stored voice: one card shows both downloads (335 MB when Whisper is there), 19 s to "Listening" on this network.
- Crash found: Whisper and Kokoro loaded at the same time stopped the runtime in 2 of 7 repeated starts ("memory access out of bounds").
  Loads now run one after the other: 12 of 12 starts good.
- The recorder now runs on the audio thread (AudioWorklet). Recall went from 0.922 to 0.956, one run each.
- Not tested: a real person, a real microphone, the agent's own voice from loudspeakers, other computers.
  Also not tested: turning a voice on in the Profile panel while the loop runs (the load can meet a transcription).

## Long first sentence cut at a natural break (`speechPieces.ts`, same day)
| | Before | After |
|---|---|---|
| Portfolio page, "What is on this page?" (3 voices) | 2406, 2377, 2372 ms | 1119, 1066, 1101 ms |
| Portfolio page, "Summarize this page" (2 voices) | 1194, 1232 ms | 1032, 1057 ms |
| Test page, 18 commands, median and slowest | 1018, 1368 ms | 987, 1152 ms |

- Kokoro time measured: 37 letters 374 ms, 91 letters 782 ms, 155 letters 1636 ms.
- No unplanned pause on the portfolio page. On the test page 3 of 27 pauses are still 183 to 387 ms. They were not studied.
- Interruptions still work 6 of 6. Nobody has rated how the cut sounds.
