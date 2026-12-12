---
id: fact_voice_output_and_qwen3_measured_20261212
entity: on_device_chat_voice
layer: current
valid_from: 2026-12-12
valid_to: null
author: claude-code
trust: machine-confirmed
---

# Voice output candidates and Qwen3-0.6B: measured on one Mac (2026-12-11/12)

Branch `claude/voice-models` (worktree `gemma4-chat-agent-wt-voice`). Plan frozen first: `benchmarks/voice/PLAN.md`
(commit 1d93efb). Full numbers: `benchmarks/voice/RESULTS.md`. Machine: Apple M-series, Chrome 158 and Playwright
Chromium. One machine only.

## Voice output (text to speech)
- KittenTTS 2 nano int8 on WebGPU passed rules V1-V5. Warm time to first audio for one sentence: 96 ms (Chrome,
  default flags, 2026-12-10; 213 ms on 2026-12-12, see below). Cold after a cached load: 121 ms. First use on a new profile: about 1.6 s (shader compile).
  Download about 27 MB. Largest frame gap 19 ms. Licence Apache-2.0.
- The user listened to the samples and approved the sound (V6) on 2026-12-12.
- KittenML ships no browser runtime. `frontend/src/lib/tts/kittenEngine.ts` runs the official ONNX graph. Its text
  front end is simplified: CMUdict from the model repo plus number, acronym and two-word rules. The BART stage is not
  ported. A word it cannot say is reported, not hidden.
- KittenTTS on WASM (1 thread): 605 ms per sentence and the page freezes. It fails V1 and V3. int4 does not load in
  onnxruntime-web 1.21.0.
- Kokoro-82M fp32 on WebGPU: 381 ms warm, but a 326 MB download (fails V4). Kokoro needs `phonemizer`, which is
  eSpeak NG (GPL-3.0). Kokoro q8 (WASM or WebGPU): about 4 s per sentence. Kokoro is not used.
- speechSynthesis stays the default. Its `start` event comes 1 ms after `speak()`. The time to the speaker is not measured.
- Speech input label "Audio is sent to Google" is true for Chrome only. Edge sends audio to Microsoft, Safari to Apple.
- PyPI `kittenml` 0.1.0 is a placeholder that prints "meow". Do not install it.

## Small decision model
- Qwen3-0.6B q4f16 WebGPU on the frozen 28-case set: 17/28 target, 16/24 operation, p50 132 ms per choice,
  570 MB file. LFM3-1.7B on the same set: 16/28, 20/24, 306 ms, 1,088 MB. The difference is noise (6-to-5 split).
- Decode speed: 82-111 tokens/s after the first token (greedy, 64 tokens, 3 runs).
- Proposal only, no swap: run `test_liquid_helper.mjs` (dev and held-out) with Qwen3 and add a consent scope first.
- No public "LFM3-350M" exists (2026-12-11). LFM2-350M and LFM2.5-350M exist. They were not run.

## Natural voice opt-in (2026-12-12, branch claude/voice-models)
- Built: `frontend/src/lib/tts/naturalVoice.ts`, text front end `tts/kittenText.ts`, engine `tts/kittenEngine.ts`.
  Consent scope `model:kitten-tts` (registry entry `kitten-tts`, 27 MB, Apache-2.0). Cache `eo-tts-kitten` is in
  `MODEL_CACHES`. Profile panel row `natural-voice-row`. Default is off. speechSynthesis stays the default voice.
- `voiceConversation.speak()` uses the natural voice only when it is on. On any error or unknown word, the browser
  voice speaks the reply and `onSpeechNote` shows why (`data-testid="voice-note"`).
- Tests: `npm run test:tts` (27 pass), `benchmarks/local_agent_tasks/test_natural_voice.mjs` (14 pass).
- Ownership split with session a7b1e177 (agreed by the user): claude-code owns the speak path and KittenTTS. That
  session owns Whisper listening, the double-speak fix in `useChat.ts` and the Qwen3 swap, in worktree
  `gemma4-chat-agent-wt-voiceloop`. That session merges this branch and does the deploy.
- Re-measured 2026-12-12 in Google Chrome: warm T1 213 ms at load average 5 (96 ms on 2026-12-10, cause of the
  difference not known). After Turn on, replies took 143-254 ms in a new profile. Under heavy load (average 40-70),
  the first sentence call after a one-word warm-up took 0.8-1 s, so the widget warms up with two calls.
  Details in `benchmarks/voice/RESULTS.md`, section "After the opt-in wiring".
