---
type: Fact
title: The chat closes on request, and the page reader downloads in the background
author: claude-code
layer: current
valid_from: 2026-12-22
status: live on paulcreates.online since 2026-12-22 (widget 463300b4781a, Pages 71280414), branch claude/voice-close-phrases, pushed to origin (not merged)
---

# User decision

- Do not show a consent card for the page reader. Say that the download runs, and start it if the device can take it.
- "Stop listening" and "I don't need you" must turn off the microphone and close the chat, after a question.

# Page reader (Qwen3.5-0.8B, 489 MB)

- The first page question without an answer starts the download. The chat shows one line with the size, the progress and a Stop button.
- `deviceCheck.ts` decides. It needs a GPU with 16-bit floats, no phone or tablet, no data saver or slow connection, 8 GB of memory where
  the browser tells it, and free storage of three times the size. If a check fails, the chat shows nothing.
- Stop and "Turn off" are stored. The reader then does not start by itself again. The settings row can turn it on.
- The LFM3 card and the Chrome Smart mode card did not change.

# Close requests (`closeRequest.ts`)

- The whole message must be the request. "Stop listening to this podcast" is a normal message.
- "Stop listening", "turn off the mic": the microphone goes off at once. Then the chat asks "Do you want to close this chat?" with two buttons.
- "I don't need you", "go away", "goodbye", "close the chat": the chat asks aloud. Yes closes it. No continues. No answer in 20 s turns the
  microphone off and the chat stays open.
- "Stop", "cancel" and "exit" alone end voice mode only, as before.
- Fixed: a closed chat kept the microphone on in voice mode. Now each way to close the chat turns it off.

# Tests

- Real Chrome with Whisper and spoken clips (`test_close_and_reader.mjs`): voice 15 of 15, typed 5 of 5, reader 11 of 11.
- `npm test` parts: 26 of 26. Smart mode 23 of 24. The failed check (N12b) also fails on live build bfe0aaadfd1f: commit f1834ad hides the chip on phones.
- Not tested: a real microphone, and other voices than the macOS voice Daniel.
- Limit: the chat does not hear a close request while it thinks. Stop and X work then.
