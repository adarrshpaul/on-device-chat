# Model candidates, measured 2026-12-22

Scripts as run on the author's Mac. They use absolute scratch paths and cached model profiles, so they need edits to run elsewhere.
- `florence.mjs`: Florence-2 on 12 synthetic OCR crops and 13 buttons in screenshots. The 20 real-page crops are not in the repo and were skipped.
- `lfm_audio.mjs`: LFM2.5-Audio-1.5B q4 with the code of Liquid's public demo. 14 spoken questions and 80 clips. Other test jobs ran on the Mac at the same time, so times can be too high.
- `lfm3_pages.mjs`: LFM3-1.7B q4f16 on the frozen real-page questions of `benchmarks/page_answers`, clean Markdown and plain text.
- Listening models: `benchmarks/misheard/asr_compare.mjs`. Turn-taking: `benchmarks/voice/turns`.
Decisions: `okf/facts/intention_live_voice_vision_control_plan_20261222.md`.
