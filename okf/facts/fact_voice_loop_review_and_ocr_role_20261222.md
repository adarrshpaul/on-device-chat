---
type: fact
layer: current
author: claude-code
valid_from: 2026-12-22
trust: voice part read from source on claude/natural-voice-flow. The measured part is a synthetic speech test. OCR numbers from benchmarks/ocr/RESULTS.md.
---

# The user rates the live voice experience as very bad (2026-12-22). This is why, from the code.

1. The loop does one step at a time: 850 ms of silence, transcription, full reply, then speech. No step overlaps another.
2. CORRECTED after the test: interruption works on synthetic speech. The agent stops in less than 80 ms and 97% of the words arrive.
   The first version of this note said that the words are lost. That was wrong. The source was the code, not a test.
3. Speech detection is a volume level (0.12 to start, 0.18 to interrupt). It does not detect speech.
   One loud frame stops the agent. Steady noise above 0.12 keeps a segment open. There is no length limit.
4. Whisper mode shows no words while the user speaks.
5. The recogniser of the browser uses `en-US` only.
6. The natural voices are off by default. The user rated the three macOS voices 1 of 5 on 2026-12-16.
7. Nobody tested the loop with a real microphone.

# Measured 2026-12-22 (benchmarks/voice/loop/RESULTS.md)
- Median 1225 ms from the end of speech to the first sound. The fixed wait is 866 ms of it. Whisper takes 203 ms.
- Noise at -40 dBFS blocks every turn. One click stops the agent 6 of 6 times.
- Only 5 of 18 replies are a useful answer (my judgement, rules only, no Gemini Nano). This may be the largest problem.

# OCR
- OCR cannot make the voice faster.
- OCR can help a decision only when the text exists in pixels and not in the page: canvas, image, scanned PDF.
- The readers were tested for reading. No test shows a better decision. The effect is not known.
- The `ocr` browse action still does not read pixels. The name is wrong (rule 7).

# Test that would settle the OCR question
Freeze a task set with image-only text and a control set with normal text. Run the harness with OCR off and on.
Count correct actions, wrong actions and added time. Keep OCR only if wrong actions do not go up.
