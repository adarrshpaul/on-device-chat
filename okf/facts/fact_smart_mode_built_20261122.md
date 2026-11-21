---
id: fact_smart_mode_built_20261122
entity: on_device_chat
property: model_strategy
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: machine-measured with a MOCK of the Chrome Prompt API. Real Gemini Nano NOT tested.
implements: intention_smart_mode_chrome_nano_20261122
branch: claude/edge-memory-profiles (not merged, not deployed)
evidence: benchmarks/local_agent_tasks/RESULTS.md (section Smart mode)
---

# Smart mode built (Chrome built-in AI as an automatic helper)

- The model picker and the Liquid download banner are gone from the UI. One chip shows Smart, a percent, Smart off, or Fast.
- One button offers Chrome's one-time download. The click is the consent. Nothing is created before the click.
- The model only turns wording into typed steps (JSON schema) or picks one visible label. Guards check it. Rules find the element, pass the safety gate and verify.
- Test on the mock: 24/24. Real Nano is not tested. Chrome 157 on the test Mac reported "unavailable".
- Fixed two privacy problems in the older engine: a CDN polyfill import, and an automatic download start.
- Memory panel has 5 groups: This site, My routines, What I learned, About me, Your data.
- Open: test with real Nano after the user approves the 4 GB download. Phones: the Prompt API list names only desktop systems, so phones use Fast mode.
