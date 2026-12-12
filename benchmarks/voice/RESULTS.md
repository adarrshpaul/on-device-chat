# Voice output and small decision model: results (claude-code, 2026-12-11)

Plan: `PLAN.md` (frozen in commit 1d93efb, sha256 in `FROZEN.sha256`, not changed after the first run).
Machine: one Mac, Apple M-series GPU (metal-3), 10 logical cores. No phone and no other GPU.
Raw data: `results/*.json` and `*.log`. Audio: `samples/*.wav`. Decision set rows: `../decision_model/results/qwen3-0.6b.json`.

## Part 1: voice output

### Measured numbers
TTFA = time from the synth call to `AudioBufferSourceNode.start()` (speechSynthesis: `speak()` to the `start` event).
"Warm" = median of 5 calls. "Cold" = first call in the page after load. "Gap" = largest time between two animation
frames during a call (60 Hz = 17 ms). Bytes = bytes received from the network on first use (CDP `encodedDataLength`).

| Candidate | Runtime | First-use download | Load (cached) | Cold TTFA T1 | Warm TTFA T1 | Warm TTFA T3 first sentence | Warm TTFA T3 whole | Gap during T3 | RTF |
|---|---|---|---|---|---|---|---|---|---|
| speechSynthesis, voice "Rishi" (en-IN, localService) | Google Chrome 158 | 0 | 0 | 5 ms | 1 ms | 1 ms | 1 ms | 19 ms | n/a |
| KittenTTS 2 nano int8, WebGPU | Google Chrome 158, default flags | 23.6 MB (HF) + 3.5 MB (ORT from jsDelivr) | 726 ms | 121 ms (first use: 1,595 ms) | 96 ms | 90 ms | 178 ms | 19 ms | 0.029 |
| KittenTTS 2 nano int8, WebGPU | Playwright Chromium | same | 720-788 ms | 120-170 ms (first use: 1,685 ms) | 96-109 ms | 90-108 ms | 177-218 ms | 17 ms | 0.03 |
| KittenTTS 2 nano int8, WASM (1 thread) | Playwright Chromium | same | 670 ms | 686 ms | 605-627 ms | 551-555 ms | 1,211-1,220 ms | 1,262 ms | 0.18 |
| KittenTTS 2 nano int4, WASM | Playwright Chromium | 8.8 MB | - | load error | - | - | - | - | - |
| Kokoro-82M fp32, WebGPU | Playwright Chromium | 326 MB (HF) + 5.6 MB (ORT) | 835 ms | 472 ms (first use: 1,957 ms) | 381 ms | 349 ms | 864 ms | 83 ms | 0.13 |
| Kokoro-82M q8, WASM (1 thread) | Playwright Chromium | 93 MB (HF) + 5.6 MB (ORT) | 694 ms | 4,195 ms | 4,073 ms | 3,849 ms | 9,973 ms | 10,382 ms | 1.43 |
| Kokoro-82M q8, WebGPU (extra, see deviations) | Playwright Chromium | 0 (same file as q8 WASM) | 764 ms | 4,459 ms | 4,187 ms | 3,925 ms | 9,454 ms | 367 ms | 1.47 |

Notes:
- The page was not cross-origin isolated (`crossOriginIsolated: false`), so ONNX Runtime WASM ran on 1 thread. The
  portfolio site is also not isolated. WASM numbers are for that setting.
- KittenTTS int4 failed to load in onnxruntime-web 1.21.0 (the version the widget loads): "two nodes with same node name
  (/GatherSliceToSplitFusion/)". Not investigated further, because int8 is already small.
- Kokoro q8 on WebGPU is as slow as WASM: the quantized operators do not run on the GPU.
- KittenTTS WebGPU and WASM give the same audio: correlation 0.9998 (T1) and 0.9999 (T3), SNR 33.9 dB and 35.5 dB.
- First use on a new browser profile adds about 1.5 s to the first call (WebGPU shader compile). The second page load
  reads compiled shaders from the profile cache.
- speechSynthesis TTFA is the `start` event. The time until sound reaches the speaker was not measured.
- Audio length of T1: KittenTTS 3.33 s, Kokoro 2.85 s, speechSynthesis 2.69 s (spoken time).

### Pass rules (PLAN.md)
| Rule | KittenTTS 2 nano int8 WebGPU | Kokoro fp32 WebGPU | Kokoro q8 WASM | KittenTTS int8 WASM |
|---|---|---|---|---|
| V1 warm TTFA T1 <= 500 ms | PASS 96 ms | PASS 381 ms | FAIL 4,073 ms | FAIL 605 ms |
| V2 cold TTFA T1 <= 1,500 ms | PASS 121 ms cached. FAIL on first use (1,595 ms) | PASS 472 ms cached. FAIL on first use | FAIL | PASS 686 ms |
| V3 largest gap <= 200 ms | PASS 19 ms | PASS 83 ms | FAIL 10 s | FAIL 1.3 s |
| V4 download <= 100 MB | PASS about 27 MB | FAIL 326 MB | PASS 93 MB | PASS |
| V5 licence allows Apache-2.0 distribution | PASS (model Apache-2.0, ORT MIT, lexicon from the model repo) | NOT DECIDED: `phonemizer` contains eSpeak NG, GPL-3.0 | same as left | PASS |
| V6 user approves the sound | PASS (user, 2026-12-12) | not asked (failed V4) | - | - |

Result: only KittenTTS 2 nano int8 on WebGPU passes. The user approved the sound (V6) on 2026-12-12. Warm-up calls
during load hide the first-use cold call (next section).

### After the opt-in wiring (2026-12-12, claude-code)
The "Natural voice" opt-in is in the widget (`frontend/src/lib/tts/naturalVoice.ts`, Profile panel row). I measured
these numbers on the same Mac while other sessions ran: load average 20-70 on 10 cores. They are slower than
the 2026-12-10 numbers above and are not comparable with them, except as a same-load reference.

- Same-load reference: `run_tts.mjs` again in Google Chrome gave warm T1 257 ms (96 ms on 2026-12-10) and warm T3
  whole 468 ms (178 ms). File: `results/kitten-webgpu-int8.chrome.recheck-20261212.json`.
- At load average 5 (22:51 IST), the same script gave warm T1 213 ms p50 (max 246 ms). Warm T3 whole was
  395 ms and cached cold T1 286 ms. File: `results/kitten-webgpu-int8.chrome.recheck-lowload-20261212.json`. V1 (<= 500 ms) still
  passes, but the 96 ms of 2026-12-10 did not repeat on 2026-12-12. The cause is not known. GPU work by other apps on
  the Mac is possible but not measured. Use "about 100-250 ms warm on this Mac", not "96 ms".
- V1 repeats one sentence. Real replies have new lengths, so `run_kitten_novel.mjs` synthesizes 12 different
  sentences after load and one warm-up call ("Ready."), in Google Chrome:
  - Profile with an earlier KittenTTS run: all 12 calls 200-338 ms, also for 7 lengths that profile had not seen.
    File: `results/kitten-webgpu-int8.chrome.novel-20261212.json`.
  - New profile: the first sentence-length call after "Ready." took 791 ms. The other 10 calls took 197-418 ms.
    File: `results/kitten-webgpu-int8.chrome.novel-freshprofile-20261212.json`. In one earlier new-profile run (output
    not saved, so not counted as a result), that call took 967 ms and one later call 913 ms.
  - New profile at load average 5: no slow call. Call 2 took 249 ms. Calls 3-12 took 143-254 ms. File:
    `results/kitten-webgpu-int8.chrome.novel-freshprofile-lowload-20261212.json`. Call 2 is the same sentence as the
    second warm-up call of the widget, so calls 3-12 are what a user gets after Turn on.
- Because of the slow call 2 under load, the widget does two silent warm-up calls during load: "Ready." and one sentence of typical length.
  The browser test measured the first reply after load in headless Chromium, from `speak()` to the first audio.
  It took 708 ms at load average 21 and 670 ms at load average 5. Headless Chromium is slower here than Google Chrome. That is not a pass or fail
  number: PLAN.md has no rule for it.
- Not measured: a machine with no other work running, and `speak()` in Google Chrome through the widget UI.
- Browser test `benchmarks/local_agent_tasks/test_natural_voice.mjs`: 14 of 14 pass. It checks the consent gate, the
  consent card and the download after consent. It also checks that Turn off deletes the files and that the natural voice
  speaks. An unknown word goes to the browser voice with a note.

### What the KittenTTS samples are
KittenML ships no browser runtime. `frontend/src/lib/tts/kittenEngine.ts` runs the official ONNX graph with the same
inputs and the same trimming as the Python package. The text front end is NOT the official one:
- Official: text normaliser -> misaki lexicon -> CMUdict -> small BART model for unknown words.
- Here: a small normaliser (prices, numbers, percent) -> CMUdict from the model repo -> camelCase split, acronym
  spelling, two-word split. The BART stage is not ported. The engine reports a word that none of these can say in `missing`.
- Function words keep full stress ("to" = tˈu, misaki gives tə). This can make the speech sound slower and flatter.
- On the 6 fixture pages, 16.7% of words (26 of 156) were not in CMUdict before I added the guess rules
  (brand names, "ANC", "utils"). I wrote the rules after this count, so this set cannot measure them.
- After the guess rules (2026-12-12, `coverage/count_missing.mjs`, in-sample, so an optimistic number):
  - Visible text of all 13 fixture pages: 1 of 127 words missing (0.8%), 1 of 60 lines.
  - Control labels in `pages.json`: 18 of 151 words missing (11.9%), 14 of 40 labels. Causes: version strings
    ("v0.5.0" gives "vzero"), "SKU-1", "js", "README", and labels cut short in the file ("Selecto").
  - Each reply with one missing word goes to the browser voice with a note. No measurement on real replies exists.

### Licence check
- Kokoro-82M (hexgrad, onnx-community ONNX): Apache-2.0. kokoro-js 1.2.1: Apache-2.0.
- `phonemizer` 1.2.1 (npm): declares Apache-2.0, but it is eSpeak NG compiled to WASM. eSpeak NG is GPL-3.0-or-later.
  Shipping it inside the Apache-2.0 widget package needs a licence decision. It is not needed if Kokoro is not used.
- kokoro-js pins transformers.js 3.x. It would load a second ONNX Runtime next to the widget's 4.3.2. The benchmark
  used a port on 4.3.2 (`frontend/bench/tts/kokoroEngine.ts`, outside `src/`).
- KittenTTS 2 nano: Apache-2.0. Its English front end has no eSpeak by design.
- The PyPI package `kittenml` 0.1.0 is a placeholder that prints "meow". It is not KittenML's code. Do not install it.
- KittenML's "Try it online" link is a hosted service, not an in-browser runtime.

### Speech input label (checked, not changed)
`ChatInput.tsx` tells the user that the browser sends the audio to Google. This is true
for Chrome. Edge sends the audio to Microsoft and Safari to Apple, so the text is wrong in those browsers.

## Part 2: small decision model

Frozen set unchanged (`shasum -c FROZEN.sha256`: OK). Runner `run_eval.mjs` unchanged. Prompt check before the run:
Qwen3's template with `enable_thinking: false` ends with an empty think block, and A-Z are single tokens.

| Model (same 28 cases) | Right target | Element cases | "None" cases | Failures that said "none" / chose a wrong element | Operation | p50 / max per target choice | Download |
|---|---|---|---|---|---|---|---|
| Qwen3-0.6B q4f16 WebGPU | **17/28** | 14/24 | 3/4 | 9 / 2 | 16/24 | 132 / 503 ms | 570 MB file (HF listing), profile 609 MB on disk |
| LFM3-1.7B q4f16 (2026-12-10, same runner) | 16/28 | 12/24 | 4/4 | 11 / 1 | 20/24 | 306 / 831 ms | 1,088 MB |

- Both right on 11 cases. Qwen3 only: D2, D3, D6, S2, S4, I1. LFM3 only: D4, P3, R1, R2, R3. A 6-to-5 split is
  noise on 28 cases.
- Wrong element picks and the helper gate (p >= 0.6 and lead >= 0.2): The gate stops Qwen3 D4 (p 0.535). Qwen3
  D8 (p 0.904) and LFM3 D8 (p 0.932) pass the gate. Both models would click the wrong control on D8.
- Transferred bytes were not logged by `run_eval.mjs`. The size above is the Hugging Face file size.
- Decode speed is not part of the pass rule. Setup: WebGPU, greedy, 64 new tokens, one warm-up run first.
  Result: 81.8, 108.2 and 111.0 tokens/s after the first token. First token in 36-37 ms. One prompt, one machine.
- Licence: Qwen/Qwen3-0.6B is Apache-2.0 (the onnx-community card has no licence field). LFM3 has the LFM Open
  License v1.0 (revenue limit).
- "LFM3-350M" does not exist as a public Hugging Face repo (checked 2026-12-11). LFM2-350M and LFM2.5-350M (with an
  ONNX export) exist. I did not run them.

Pass rule (>= 16/28): PASS by one case. Proposal, not done: Qwen3-0.6B can replace LFM3-1.7B as the opt-in
helper model. Do two steps before that. First, run `benchmarks/local_agent_tasks/test_liquid_helper.mjs` (dev and held-out sets)
with it. Second, add a new consent scope. Against it: the operation question is worse (16/24 compared with 20/24). For it: half the
download, about 2.3 times faster per choice, Apache-2.0.

## Deviations from the frozen plan (1d93efb)
1. KittenTTS phonemes come from the simplified in-browser front end above. The plan said "official Python front end".
   The user did not approve that download.
2. I added the guess rules (numbers, acronyms, joined words) after the 16.7% count on `pages.json`.
3. `kokoro:webgpu:q8` was an extra candidate. It used the already downloaded q8 file.
4. The Kokoro q8 WASM run named "cached" was first use: the first attempt stopped when Vite reloaded the page after it
   optimised the new `phonemizer` dependency. `kokoro-wasm-q8.cached2.json` is the real cached run (load 694 ms).
5. I ran KittenTTS WebGPU again after the front-end change. The phonemes for T1 and T3 did not change. The
   first numbers are in `kitten-webgpu-int8.cached.pre-g2p-edit.json`.
6. Model runs used Playwright Chromium with `--enable-unsafe-webgpu`. KittenTTS WebGPU was also run in Google Chrome
   with default flags (rows above).
7. The section "After the opt-in wiring" was not in the plan. I measured it under heavy machine load. It changes
   no pass or fail result.
