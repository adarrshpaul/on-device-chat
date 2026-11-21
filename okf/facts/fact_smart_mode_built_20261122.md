---
id: fact_smart_mode_built_20261122
entity: on_device_chat
property: model_strategy
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: machine-measured. 24 checks on a MOCK of the Prompt API, then a run on real Gemini Nano (Chrome 157, M5, 16 GB).
implements: intention_smart_mode_chrome_nano_20261122
branch: claude/edge-memory-profiles (not merged, not deployed)
evidence: benchmarks/local_agent_tasks/RESULTS.md (section Smart mode)
---

# Smart mode built (Chrome built-in AI as an automatic helper)

- The model picker and the Liquid download banner are gone from the UI. One chip shows Smart, a percent, Smart off, or Fast.
- One button offers Chrome's one-time download. The click is the consent. Nothing is created before the click.
- The model only turns wording into typed steps (JSON schema) or picks one visible label. Guards check it. Rules find the element, pass the safety gate and verify.
- Mock test: 24/24. Real Gemini Nano: 18/21 task runs (prompt v2, tuned after a first run), safety cases 9/9, prompt time median 1.6 s, first session after a page load up to 8 s (the widget now warms the model).
- Real download through our button: 23 minutes, 4.2 GB. Consent path and progress UI worked on the real engine.
- First prompt: the model planned only `search` for "grab me ...". The final message now says how the request was read.
- Real limit: "what's on sale" -> search "sale", because the Deals link was hidden in a menu (0/3).
- A Playwright launch of Chrome reports "unavailable". Launch Chrome plainly and attach over CDP (real_chrome.mjs).
- Fixed two privacy problems in the older engine: a CDN polyfill import, and an automatic download start.
- Memory panel has 5 groups: This site, My routines, What I learned, About me, Your data.
- Open: other languages, phones (the Prompt API list names only desktop systems), memory use, more phrases. Test model profile: ~/.cache/eo-nano-test-profile (4.2 GB).
