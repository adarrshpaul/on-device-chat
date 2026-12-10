# Voice output and small decision model: pre-registered plan (claude-code, 2026-12-11)

This file was written and hashed (FROZEN.sha256) BEFORE any candidate model was downloaded or run.
Do not change the texts, definitions or pass rules after the first run. Record any change as a dated note
at the end, with the reason.

## Part 1: voice output

### Candidates
| Id | What runs | Runtime in the browser |
|---|---|---|
| `speechsynthesis` | `window.speechSynthesis`, the voice the widget picks today (`voiceConversation.ts`) | browser built-in, 0 MB |
| `kokoro-webgpu-fp32` | onnx-community/Kokoro-82M-v1.0-ONNX `model.onnx` | transformers.js 4.3.2 `StyleTextToSpeech2Model`, device webgpu |
| `kokoro-wasm-q8` | same repo, `model_quantized.onnx` | transformers.js 4.3.2, device wasm |
| `kitten2-nano-int8` | KittenML/kitten-tts-2-nano `kitten_tts_2_nano_en.onnx` | onnxruntime-web (the copy inside transformers.js), wasm; webgpu also tried |

Kokoro phonemes come from `phonemizer` (npm, eSpeak NG in WASM), as kokoro-js does it.
Kitten 2 has no browser G2P. Its phonemes are made OFFLINE by the official Python front end for the frozen texts
only. Kitten numbers are therefore "model only": they do not include text-to-phoneme time in the browser.

### Frozen texts
- T1 (1 sentence): `I added the wireless keyboard to your cart.`
- T3 (3 sentences): `I found three laptops on this page. The cheapest one has a fourteen inch screen. Do you want me to open it?`

### Definitions
- TTFA, whole reply: time from the synth call to the moment the first audio buffer is passed to `AudioBufferSourceNode.start()`,
  when the whole text is synthesized in one call.
- TTFA, first chunk: the same, when the text is split at sentence ends and only the first sentence is synthesized before playback.
  For T1 both values are the same.
- TTFA, speechSynthesis: time from `speechSynthesis.speak()` to the utterance `start` event.
- Load: time to create the model session. "First use" = empty browser cache (includes download). "Cached" = second
  page load with the HTTP cache full.
- Cold call: the first synth call after load in that page.
- Warm call: median of 5 calls after the cold call.
- Real-time factor (RTF) = synth time / audio duration.
- Blocking: during synth calls, count `longtask` entries (PerformanceObserver) and record the largest gap between
  `requestAnimationFrame` callbacks.
- Bytes: bytes actually transferred, from the network log, not from the Hugging Face file list.

### Machine
This Mac (Apple M-series), Google Chrome (headed, through Playwright channel "chrome") for speechSynthesis and for
listening; Playwright Chromium for the model runs. One machine. No phone.

### Pass rules for an opt-in "Natural voice" (all must hold)
- V1 warm TTFA (first chunk) for T1 <= 500 ms.
- V2 cold TTFA (first chunk) for T1 <= 1500 ms after load.
- V3 largest rAF gap during a T3 synth call <= 200 ms in the shipped setup (main thread or Worker).
- V4 download for the shipped device/dtype pair <= 100 MB.
- V5 every part that would ship (model, runtime, G2P) has a licence that allows distribution in an Apache-2.0 package.
  A GPL-3.0 part (for example eSpeak NG) fails V5 unless it is loaded as a separate, opt-in, clearly licensed asset
  AND the user approves that.
- V6 the user listens to the WAV files in `benchmarks/voice/samples/` and approves the sound. Quality is the user's call,
  not a number in this file.

If no candidate passes V1-V5, nothing is built and speechSynthesis stays the only voice output.

## Part 2: small decision model

- Candidate: onnx-community/Qwen3-0.6B-ONNX, q4f16, WebGPU, transformers.js 4.3.2.
- Set: `benchmarks/decision_model/` frozen 28 cases (`FROZEN.sha256`, unchanged). Runner: `run_eval.mjs`, unchanged.
- Before the scored run: print the decoded prompt tail for one case and check it ends with an empty think block
  (`enable_thinking: false` works). If it does not, the run is invalid.
- Pass rule: target score >= 16/28 (LFM3-1.7B, same set). Only then propose a swap.
- Report also: operation score, p50 and max time per target choice, transferred bytes.
- Separate decode-speed test (labelled, not part of the pass rule): greedy, 64 new tokens, 3 runs, one fixed prompt,
  tokens per second after the first token.
- "LFM3-350M": not on Hugging Face as a public repo (checked 2026-12-11). LFM2-350M and LFM2.5-350M(-ONNX) exist.
  They are not run unless the user asks.
