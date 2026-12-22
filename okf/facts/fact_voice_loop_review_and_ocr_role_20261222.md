---
type: fact
layer: current
author: claude-code
valid_from: 2026-12-22
trust: voice part read from source on claude/natural-voice-flow. No new audio run. OCR numbers from benchmarks/ocr/RESULTS.md.
---

# The user rates the live voice experience as very bad (2026-12-22). This is why, from the code.

1. The loop does one step at a time: 850 ms of silence, transcription, full reply, then speech. No step overlaps another.
2. Interruption loses words. `onaudioprocess` stores audio only in the state "listening". `startListening()` then clears the buffer.
   So the words that interrupt the agent are not recorded.
3. Speech detection is a volume level (0.12 to start, 0.18 to interrupt). It does not detect speech.
   One loud frame stops the agent. Steady noise above 0.12 keeps a segment open. There is no length limit.
4. Whisper mode shows no words while the user speaks.
5. The recogniser of the browser uses `en-US` only.
6. The natural voices are off by default. The user rated the three macOS voices 1 of 5 on 2026-12-16.
7. Nobody measured the time from the end of speech to the first sound. Nobody tested the loop with a real microphone.

# OCR
- OCR cannot make the voice faster.
- OCR can help a decision only when the text exists in pixels and not in the page: canvas, image, scanned PDF.
- The readers were tested for reading. No test shows a better decision. The effect is not known.
- The `ocr` browse action still does not read pixels. The name is wrong (rule 7).

# Test that would settle the OCR question
Freeze a task set with image-only text and a control set with normal text. Run the harness with OCR off and on.
Count correct actions, wrong actions and added time. Keep OCR only if wrong actions do not go up.
