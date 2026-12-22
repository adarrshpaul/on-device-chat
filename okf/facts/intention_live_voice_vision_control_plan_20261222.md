---
type: intention
layer: current
author: claude-code
valid_from: 2026-12-22
trust: measured on one Apple M5 Mac with 16 GB, in Chrome, with synthetic voices and small sets. Sources are named. Items marked UNTESTED have no result.
---

# Plan: live voice, vision and full browser control (2026-12-22)

The user wants a harness that controls the browser, listens and replies like a person, and uses vision to decide better.
The user does not want rework. This plan adds to the current code. It does not replace the planner, the safety gate or the checks.

## Rule that does not change

Rules act. Models suggest. The planner checks each step on the page. A model output never clicks without the safety gate.

## What we have

- Planner with checks on the page, safety gate, graph memory, page answers (35 of 42 real-page questions after tuning).
- Misheard words: 81 of 103 unseen commands end right (13 of 103 before). No wrong button. Commit 7659d0c.
- Voice loop: 1222 ms median delay. 866 ms of it is a fixed wait. Whisper tiny. Volume level as speech detection.
- Extension: trusted click, hover, text and key input through `chrome.debugger` (CDP), network-idle wait, tab open, switch, close and list.
- The website widget cannot use CDP. A page script controls only its own page. Only the extension can control other sites.

## What we measured today

| Job | Candidate | Result | Decision |
|---|---|---|---|
| Listen | Whisper tiny (now), 152 MB | 57 of 80 clean, 33 of 80 noisy, 154 ms | replace |
| Listen | Whisper base, 291 MB | 71 of 80 clean, 45 of 80 noisy, 224 ms | use |
| Listen | Moonshine base | 68 of 80 clean, 40 of 80 noisy, 93 ms | second choice |
| Listen | Whisper small | 71 of 80 clean, 53 of 80 noisy, 528 ms | too slow for live talk |
| Hear speech | Silero VAD, 2 MB | 0 of 90 noise and click clips heard as speech, 60 of 60 noisy commands heard | use |
| End of turn | Smart Turn v3 q4, 8 MB | accepts 220 of 300 finished and 170 of 300 unfinished turns | do not use |
| Audio to audio | LFM2.5-Audio-1.5B q4, about 1.7 GB | first audio frame about 0.7 s, 41 ms per 80 ms frame (real time). Several replies invent facts ("Two dollars" for a ten dollar plan) | do not let it answer |
| Listen | the same model | 60 of 80 clean, 22 of 80 noisy | do not use |
| Read pixels | Florence-2-base-ft, about 340 MB | finds 12 of 13 buttons with a click point inside the button, about 1.1 s per screen | use for position |
| Read pixels | the same model, small crops | 0.607 word recall. Tesseract 0.959 and PaddleOCR 0.893 on the same 12 crops | use Tesseract for text |
| Answer | LFM3-1.7B, clean Markdown | 29 of 42 right, 1 wrong, 12 "not found", 10 of 10 no-answer cases, 1.9 s to the first word | second opinion |
| Answer | LFM3-1.7B, plain page text | 26 of 42 right, 10 of 10 no-answer cases, 2.9 s to the first word | do not use |

- The Markdown result has 20% fewer tokens (median 1366 against 1717). The difference of 3 answers is small. It can be chance.
- LFM3 gives the right answer for 3 of the 4 wrong answers of the page rules. The best possible mix of both is 39 of 42 on this seen set.
- The audio test used 14 spoken questions. Nobody judged the sound quality.
- Haru (higurashi-ai/Haru, Apache-2.0) does not run in a browser. The browser part is a client of a local server on port 8998.
  The 4B model is 10.5 GB. This Mac has 16 GB of memory. We did not run Haru.

## Steps

1. **Listening.** Silero VAD replaces the volume level. Whisper base replaces Whisper tiny. Then test shorter waits (300 to 500 ms).
   Show the words while the user speaks. Pass: no send on noise, no stop on a click, median delay below 800 ms, 15 of 18 useful replies or more.
2. **Replying.** A natural voice becomes the default in voice mode. It starts at the first finished sentence. Kokoro is in the code.
   UNTESTED: LFM2.5-Audio in text-to-speech mode, which would read our checked answer with a live voice. UNTESTED: Phonon (31M).
   Phonon needs a Transformers.js version that is not in 4.3.2 or 4.4.0-next.1. Pass: the user rates the voice 4 of 5 or more.
3. **Better answers.** Add the clean Markdown reader. LFM3 checks the page rules when the match is weak. Rules answer first, because LFM3 needs 1.9 s.
   Pass: more right and fewer wrong answers than the rules alone on a new unseen set.
4. **Vision.** Florence-2 gives positions and Tesseract gives text, only where the DOM has no text (canvas, image, scan).
   Pass: the same tasks with vision on and off. More right actions, no more wrong actions. If not, remove it.
5. **Browser control (extension only).** Add to the CDP code: drag and drop, file upload, screenshots for step 4, the accessibility tree,
   cross-origin frames. Then use the tab tools in one task over two sites. Chrome shows a debugging bar during use.
6. **Tasks that survive.** Save each step so that a task continues after a crash or a restart. A closed laptop cannot run an on-device task.
   The task can only continue after the laptop opens.

## TurboQuant

- TurboQuant compresses the KV cache and search vectors. It does not make the download smaller. It does not reduce the voice delay.
- The LFM3 global KV cache is about 3 GiB at 256K tokens (computed from the config). That is about 16 MB at 1366 tokens and about 96 MB at 8K tokens.
  The clean Markdown reader already removes the need. Our 1000 memory vectors use 1.5 MB.
- Use it only if a long-page mode needs more than about 32K tokens. The simulation of 2026-12-08 supports 4 bits. No browser runtime test exists.

## Consent

The user approved downloads for tests. The public widget still asks for consent. The user must decide that separately,
because a visitor would download 0.3 GB or more.

## Not tested

A real person, a real microphone, speaker echo, other hardware, phones, and all models loaded at the same time (memory).
