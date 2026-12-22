# Live voice loop test: plan (written before any run, 2026-12-22)

Widget under test: build 5c4c4b039e66 (live on paulcreates.online). Whisper tiny fp32 on WebGPU. Default browser voice.
Real Google Chrome, temporary profile. `getUserMedia` is replaced: clips play into the mic stream. So the end of speech is known.

Clips: macOS `say` voices Aman (en_IN), Daniel (en_GB), Samantha (en_US), 6 phrases each, trimmed, set to -20 dBFS RMS.

| Id | Measure | Pass mark |
|---|---|---|
| V1 | Median time from the end of speech to the first sound (start line or reply) | <= 1200 ms |
| V2 | 90th percentile of the same time | <= 2000 ms |
| V3 | Word recall of the transcripts | >= 0.90 |
| V4 | Interruption: words of the interrupting phrase that reach the transcript | >= 0.90 |
| V5 | Turn is sent within 3 s after speech when steady room noise continues | all levels of noise used |
| V6 | Quiet speech (12 dB lower) is transcribed | >= 0.90 of turns |
| V7 | One 60 ms loud click does not stop the agent | 0 stops |

Limits known now: synthetic speech, no room echo, no real microphone, one fast Mac. Real speech can only be equal or harder.
The 850 ms wait, Whisper, the planner and the voice start are reported as separate parts.
