---
type: fact
layer: current
valid_from: 2026-12-16
valid_to: null
author: claude-code
trust: web pages and file listings read on 2026-12-16 (not run by us). Latency numbers below are vendor claims. We measured none of them.
branch: claude/natural-voice-flow
builds_on: benchmarks/voice/RESULTS.md
---

# Request and what we know before any new measurement

The user said the chat should talk like a live human with no latency, and that the voice sounded very robotic.
The parent session relayed this on 2026-12-16. The user wants more natural voices with low first-audio time.
They also want the flow to be: the user speaks, the agent says in one short sentence what it will do, the user says yes, the agent acts at once.

## How the voice loop behaves today (read from code, not measured)
- In `frontend/src/lib/voiceConversation.ts`, `handleAutoSend` awaits `onUserSpoke(query)`. That call returns the whole reply.
  Speech starts only after it returns.
- The end-of-speech pause is 850 ms (`END_SILENCE_MS`). Whisper then transcribes the segment. Its time is not measured here.
- `speakNatural` in `tts/naturalVoice.ts` splits the reply into sentences. It synthesizes them one after another and schedules playback.
  So sentence streaming exists inside one reply. It does not exist between the model and the voice.
- No instant acknowledgement exists. I found no spoken yes or no for the confirm card yet. I did not search the whole code.

## Candidates (sizes from Hugging Face file listings on 2026-12-16)
| Candidate | Size | Licence (card text) | Browser runtime | Notes |
|---|---|---|---|---|
| KittenTTS 2 nano int8 | 23.6 MB | Apache-2.0 | WebGPU, measured | Today's opt-in voice. User called it robotic on 2026-12-16. |
| Kokoro-82M fp32 | 325.5 MB | Apache-2.0 | WebGPU, measured 2026-12-10 | Samples exist. eSpeak NG phonemizer is GPL-3.0. Over the 100 MB rule. |
| Kokoro-82M fp16 | 163.2 MB | Apache-2.0 | not measured | Over the 100 MB rule. |
| Kokoro-82M q8f16 | 86.0 MB | Apache-2.0 | not measured | The q8 file ran slow on WebGPU earlier. q8f16 is a different file. |
| Pocket TTS ONNX WebGPU port (community, danyalmalik) | 65.1 MB (flow_lm 53.1, mimi 8.6, text 2.6) | CC BY 4.0 on the port card | onnxruntime-web WebGPU | English, one voice (alba), streams 80 ms frames. Kyutai claims about 200 ms to first audio on a MacBook Air M4 CPU. Not measured by us. |
| Supertonic 3 | about 398 MB (vector estimator 256.5, vocoder 101.4, text encoder 36.4, duration 3.7) | code MIT, weights OpenRAIL-M | onnxruntime-web WebGPU/WASM | 31 languages. The GitHub repo shows "archived by the owner on Sep 9, 2026". Over the 100 MB rule. |
| macOS voices through speechSynthesis | 0 MB | system | built in | This Mac has no Premium or Enhanced voice installed (`say -v '?'`). The user can install them in System Settings. |
| Chrome "Google Natural" voices | 4 to 15 MB per voice | Google, not for redistribution | internal to Chrome | One article says Chrome keeps them away from `window.speechSynthesis`. A web page cannot use them. Not verified by us. |
| Phonon 31M | about 84 MB (article) | Apache-2.0 (article) | LiteRT.js | One article only. Not researched. No latency number. |
| Piper voices | 30 to 60 MB each (article) | MIT code and voices (article) | WASM CPU | Uses an eSpeak NG phonemizer, so the GPL question is the same as Kokoro. Not researched further. |

Not read: the LICENSE files of Supertonic and Pocket TTS. Pocket TTS weights show CC BY 4.0 on the Hugging Face card.
Kyutai's page says its prohibited uses include voice cloning without consent and passing off generated audio as a real recording.

## What we did without downloads
- Rendered two macOS voices (Samantha en-US, Daniel en-GB) with `say` to `benchmarks/voice/samples/macos-*_T1.wav` and `_T3.wav`.
- Built a blind listening page: `benchmarks/voice/listen/index.html`. It plays 5 voices on the two frozen texts, shuffled, names hidden.
  Voices: KittenTTS, Kokoro fp32 (voice af_heart), macOS Rishi, Samantha and Daniel.
- Served it on `http://127.0.0.1:4360/listen/index.html` from `benchmarks/voice` for the user to open. All 10 clips load.

## Not done
- I downloaded and ran no new model. The user has not approved a download yet.
- Naturalness is the user's call. We have no listening result yet.
