---
id: intention_smart_mode_chrome_nano_20261122
entity: on_device_chat
property: model_strategy
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: ideas from the user (2026-11-22), not built, not measured
sources: github.com/Ar9av/gemini-nano-chrome (MIT, README read), google-research/harness2 (README read)
---

# Ideas: Smart mode on Chrome built-in AI, fewer options, memory in categories

## User ideas
1. Show fewer options. Group memory into a few categories.
2. Remove the model choice from the user. Download models step by step.
3. Integrate deeply with Chrome, because most users run Chrome.

## Facts from the Chrome repo (README)
- Chrome has a built-in Prompt API (`LanguageModel`). `availability()` returns unavailable, downloadable, downloading or available.
- The first `create()` starts the download (about 4 GB). `create({monitor})` reports progress.
- `responseConstraint` takes a JSON Schema and returns parseable JSON. Our widget does not use it (grep finds 0 uses).
- `session.contextUsage` and `contextWindow` show how full the context is.
- Requirements: Chrome 138+, Windows, macOS, Linux or ChromeOS. 22 GB free storage. GPU with 4 GB VRAM, or 16 GB RAM and 4 cores. The list names no phone. Phone users need the rule planner.

## Design
- One automatic mode. Order: Chrome built-in model if available, then rules. The user picks nothing. Consent stays: no multi-GB download without a click.
- Nano never acts. It turns a goal into one of our typed steps with a schema (enum of step kinds), or picks one candidate from a list. Code then resolves the target on the live page, runs the gates and verifies.
- Memory UI in 4 groups: This site (pages), My routines, What I learned (lessons), About me (notes).
- Progressive: rules work at 0 MB at once. A quiet status chip shows download progress. Features upgrade when the model is ready.
