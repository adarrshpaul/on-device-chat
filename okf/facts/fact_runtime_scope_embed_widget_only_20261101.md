---
id: fact_runtime_scope_embed_widget_only_20261101
entity: on_device_chat
property: runtime_scope
layer: current
valid_from: 2026-11-01T23:59+0530
author: claude-code
source: user decision 2026-11-01 ("embed widget only")
---

# Runtime scope: embedded widget only (no browser extension)

The "control complex websites" goal (inspiration: Siri-style multi-turn + on-screen understanding; Meta-Harness
arXiv 2603.28052; google-research/harness2) is pursued **only through the embedded npm widget**.

Consequence (architectural honesty): a page script can only read and drive the page it is embedded in (same origin).
"Any website" therefore means "any site that embeds on-device-chat" (openplc, aasx, portfolio, and copper-wasm only if
its owner adds the widget). Cross-origin iframes, other tabs and arbitrary sites are out of scope; never claim them.
Canvas/WASM state (e.g. OpenPLC ladder canvas, copper-wasm schematic) needs an app-provided action/state API or
screenshot-of-own-page perception; the DOM alone does not expose it.

Model policy (user, 2026-11-01): **100% on-device only** - never call a cloud model; measure task success and show it
honestly (lower success on long multi-step plans is accepted, not hidden).
First milestone (user, 2026-11-01): **Siri-like chat UX first** - threads (pin/rename/delete/search), multi-turn context
without repeating names, typed + dictated input and spoken replies, on-screen understanding of the host page; the
scripted task suite + Meta-Harness-style loop comes after.
