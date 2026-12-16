---
type: fact
layer: current
valid_from: 2026-12-16
valid_to: null
author: claude-code
trust: code written and tests run on 2026-12-16 with the real fp32 model on one Mac (Apple M-series, Playwright Chromium, WebGPU). Deployed the same day (see Deployed). The sound of the word list front end is not rated.
branch: claude/natural-voice-flow
builds_on: fact_natural_voice_candidates_20261216.md
---

# Decision
The user chose "fp32 opt-in" on 2026-12-16. I took this as: ship Kokoro-82M fp32 as an opt-in voice, and the user waives gate V4 (download over 100 MB).
It does not approve a deploy. It does not approve eSpeak NG (gate V5). It does not rate the new front end (gate V6).

# What exists now (branch `claude/natural-voice-flow`)
- `frontend/src/lib/tts/kokoroEngine.ts`: Kokoro on transformers.js. Its text front end is the Kitten word list only. No file in `src/` loads eSpeak NG (GPL-3.0).
- `frontend/src/lib/tts/audioUtil.ts` `cleanSynthAudio`: it checks and trims every model output. NaN, infinite or silent audio throws, so the caller uses the browser voice.
- `frontend/src/lib/tts/naturalVoice.ts`: two voices. Standard is KittenTTS (27 MB, consent `model:kitten-tts`). High quality is Kokoro fp32 (335 MB, consent `model:kokoro-tts`). High quality speaks when both are on.
  Turning a voice off deletes only its files. The word list stays while any voice needs it.
- `frontend/src/components/ProfilePanel.tsx`: a second row, "High quality natural voice". Default off. The consent card names the model, 335 MB, source, licence and says the download is large.
- `frontend/bench/tts/kokoroEngine.ts` is now a thin subclass for the benchmark. It keeps the eSpeak path (GPL, outside `src/`) and returns raw output.
- Listening page: voice "kokoro32k" (fp32 with the word list). The user has not rated it.

# Measured with the real model (cached weights, no network)
- Load from the cache and warm-up: 1627 ms.
- First audio after the call, for a one-sentence reply. I ran three sets of three warm runs.
  Set 1 (milliseconds): 504, 408, 428.
  Set 2 (milliseconds): 500, 417, 412.
  Set 3 (milliseconds): 502, 427, 422.
  In each set the first run is near 500 ms. The later runs are near 420 ms.
  The first call also creates the audio context. I did not test if that is the cause.
  The median of each set is under the 500 ms gate (V1). The first reply is at the gate, not under it.
- The harness run (`kokoro-webgpu-fp32-kitten.cached.json`): warm T1 389 ms, cold after load 459 ms, longest frame gap 33 ms, no long task.
  All 16 calls have signal.
- First use needs the download: 326.2 MB from Hugging Face and 5.6 MB of runtime (measured 2026-12-10, 14.8 s load, first audio 1957 ms). V2 reports the cached number first.

# Finding: the fp32 output has long silence at both ends
- Both fp32 clips start with about 330 ms of silence and end with about 450 ms (eSpeak and word list alike).
- Played sentence by sentence, this made a pause of about 800 ms between sentences.
- `cleanSynthAudio` keeps 30 ms before and 60 ms after the voice, and the player adds a 60 ms gap. The page now plays a pause of exactly 150 ms (measured: 150, 150).
- Time to first sound is also about 300 ms shorter than the first-audio number above, because the leading silence is gone.

# Failure handling (found by reading how speak() uses the voice, then tested)
- A failed load is not retried for 60 s. Before this, every spoken reply started the 326 MB download again (test: 4 requests, then 8 after the second reply).
- A reply that comes while the voice is still downloading is spoken by the browser voice. The user gets one note. Before this, the reply waited for the whole download.
- "Turn off" clears an error state. Before this, the error stayed.
- A browser that deletes the cache would make the voice download 335 MB again without a new card, because the browser keeps the consent. I did not change this. It is a limit.

# Tests (all pass)
- `npm run test:tts`: 27 Kitten text checks and 21 Kokoro checks (NaN refusal, trim, no GPL import, registry).
- `benchmarks/local_agent_tasks/test_natural_voice_kokoro.mjs`: 26 checks. Part B uses the real model from a copied profile. It also checks that fp16 (NaN on WebGPU) throws and does not play silence.
  Part C uses empty profiles with Hugging Face blocked: a failed download, then a download that stays open. Restart Vite after you edit `src/`, or two copies of `naturalVoice.ts` load and Part C checks the wrong one.
- `benchmarks/local_agent_tasks/test_natural_voice_kokoro_ui.mjs`: 11 checks on the built widget. It opens the consent card and answers "Not now". It downloads nothing.

# Not done, and open
- The user must rate "kokoro32k" against the eSpeak fp32 clip they rated 5/5.
  The word list keeps full stress on small words ("to" sounds like "too"). If it sounds worse, the options are: add reduction rules for small words, add eSpeak as a separate GPL opt-in asset, or keep Kitten.
- `test_natural_voice.mjs` (the Kitten flow) needs a 24 MB download. I did not run it after this change. Nobody approved that download.
- No test with a real microphone. No deploy. The first-use download time on a slow network is not measured.
- Pocket TTS stays unbuilt.

# Deployed (2026-12-16, the user said "Yes, deploy")
- Widget c10de04bc446 (920448 bytes) is live on paulcreates.online as Pages a824ee8e. Showcase commit: see `git log` of branch claude/portfolio-showcase.
- The live widget before this was 81dc7fc692ef. Commit 993ba5f (its source) is in the history of this branch, so no earlier change was lost.
  The new stylesheet drops 4 utility classes and adds 2.
  They match the decision-card and voice-row changes.
- The deploy covers the whole branch.
  It includes spoken start and result lines, a spoken yes or no for plan approval and the greeting fix.
  It also has the end of the fake confidence badge and the opt-in high quality voice.
- Deploy method: copy `frontend/dist/on-device-chat.min.js` and `style.css` into the showcase `public/` and `src/` folders,
  set `?v=0.5.0-c10de04bc446` in `src/index.html`, run `npm run build`, then
  `env -u CLOUDFLARE_API_TOKEN npx wrangler pages deploy dist/cloudflare --project-name=cloudfare-portfolio-app --branch=main --commit-dirty=true`.
- Check before the deploy: built site served locally, the new file loads with `?v=0.5.0-c10de04bc446`, no console error, both voice rows show Off.
- Check after the deploy: the custom domain and the `pages.dev` host serve the same file (hash prefix c10de04bc446). The live page loads it.
  The live Profile panel shows both voice rows Off and the Phase 1 memory panel. The console has no error.
- Not done on the live site: I turned no voice on, so the 335 MB download and the voice itself did not run there. No agent task ran there.
