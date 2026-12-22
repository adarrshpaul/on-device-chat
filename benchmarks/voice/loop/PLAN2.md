# New listening: plan (written before any code change, 2026-12-22)

Change: Silero VAD detects speech (it was a volume level). Whisper base transcribes (it was Whisper tiny). Transcription starts
after a short silence, and the text decides how long the loop waits: a finished sentence is sent soon, an unfinished one ("click the") later.
The same clips, page and browser as `PLAN.md`. Baseline: `RESULTS.md` and `results/turns-after-replies.json`.

| Id | Measure | Before | Pass mark |
|---|---|---|---|
| L1 | Median time from the end of speech to the first sound, 18 turns | 1222 ms | <= 800 ms |
| L2 | Useful replies, judged by the author | 15 of 18 | >= 15 of 18 |
| L3 | Word recall | 0.935 | >= 0.935 |
| L4 | Interruption: words that arrive | 0.967 | >= 0.90 |
| L5 | Steady noise at -50, -40, -35 and -30 dBFS (speech at -20): the turn is sent within 3 s | fails from -50 (replaced microphone) | all four |
| L6 | Speech 12 dB lower is transcribed | 18 of 18 | >= 17 of 18 |
| L7 | A 60 ms click stops the agent | 6 of 6 | 0 of 6 |
| L8 | A 500 ms pause inside the sentence: it arrives as one turn | not measured | >= 14 of 18 |
| L9 | Words appear on the screen before the turn is sent | never | >= 16 of 18 turns |
| L10 | Noise only at -40 dBFS for 10 s: turns sent | not measured | 0 |

Limits: synthetic voices, no speaker echo, no real microphone, one Mac.
