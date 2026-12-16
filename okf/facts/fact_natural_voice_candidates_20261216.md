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
They also want this flow. The user speaks. The agent says in one short sentence what it will do. The user says yes. The agent acts at once.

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

## Measured on 2026-12-16 (Playwright Chromium, WebGPU, same harness as RESULTS.md)
| Voice | Download | Warm T1 first audio (p50) | Warm T3 whole (p50) | Cold after load, cached | Cold on first use |
|---|---|---|---|---|---|
| Kokoro fp32 (earlier run) | 326 MB | 381 ms | 864 ms | 472 ms | 1957 ms |
| Kokoro fp16 | 163.8 MB | 235 ms | 533 ms | 404 ms | 1899 ms |
| Kokoro fp16, Kitten word list instead of eSpeak | 163.8 MB, plus the 3.4 MB word list | 239 ms | 592 ms | 322 ms | not run |

- PLAN.md V2 says "cold TTFA after load". RESULTS.md reports the cached cold number first and the first-use number in brackets. I kept that format.
  On first use fp16 is 1899 ms, over the 1500 ms limit. From the cache it is 404 ms.
- The word list comes from the KittenTTS repo (`g2p/cmu_misaki_us.json`). Its phonemes use misaki symbols. All characters are in Kokoro's 115-character vocabulary.
  T1 and T3 have no missing words. A word that is not in the list stays a known limit (`MissingWordsError`).
- Whether the word-list spelling sounds as good as eSpeak is open. The user has not rated that clip.

## User ratings (V6), 2026-12-16
Source: `benchmarks/voice/results/listening_v1_20261216.json`, from the listening page (1 robotic to 5 human).
The file does not say if the user rated before or after the page showed the names. The fp16 clips were not in that version of the page.
| Voice | T1 | T3 |
|---|---|---|
| Kokoro fp32, voice af_heart | 5 | 5 |
| KittenTTS 2 nano int8 | 5 | 4 |
| macOS Rishi, Samantha, Daniel | 1 | 1 |
- The user also said in chat that Kokoro fp32 "feels the best".
- The default browser voice today is macOS Rishi, rated 1. The opt-in Natural voice is KittenTTS, rated 5 and 4.
  One reading: the voice the user called robotic was the default browser voice, not Kitten. This is not verified. We do not know which voice they heard in the live app.

## Gate conflict (decision for the user, not for the agent)
- Kokoro fp32 fails V4 (326 MB against 100 MB) and V5 (eSpeak NG is GPL-3.0). V6 (the user's ear) passes.
- A rating does not change V4 or V5. `frontend/bench/tts/kokoroEngine.ts` stays out of `src/` until the user decides.
- Options to put to the user:
  1. Keep KittenTTS. It passes all gates.
  2. Ship Kokoro fp16 with the Kitten word list as an opt-in large download. It is still 163.8 MB, so V4 needs an explicit decision.
  3. Use Kokoro with eSpeak as a separate, clearly licensed GPL opt-in asset. V5 allows this only on those terms.

## Not done
- The user approved the Pocket TTS download (65 MB). I did not build it. It needs its own engine: a flow-LM loop with a cache, a streaming Mimi decoder and a Unigram tokenizer. I held it back once the user named a favourite.
- No test with a real microphone. No Whisper timing. No deploy.
