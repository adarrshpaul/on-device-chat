---
type: Fact
title: Page reader in the chat (Qwen3.5-0.8B with page memory)
author: claude-code
layer: current
valid_from: 2026-12-22
status: live on paulcreates.online since 2026-12-22 (widget 8cf2dd2f9368, Pages deployment 5aec9cfa), source not pushed
---

# What it does

- The user turns it on: a card after a question without an answer, or the settings row. The download is 489 MB. WebGPU only.
- While the chat is open, the model reads the page in the background. It reads again when the text changes.
- Rules answer first. The model answers when the rules find nothing, or when the rule score is below 0.8.
  A table row and a yes or no question with a rule answer stay with the rules.
- `pageSupport.ts` drops an answer when no single place on the page has its numbers, its names and most of its words.
  The chat shows the page line under the answer. The model cannot act on the page.

# Results

- Unseen questions, first run: 12 of 24 right (rules only: 10). Wrong lines or facts on all 36: 5 (rules only: 9). Median answer time 0.34 s.
- One pass mark was not met: the model stated 3 wrong facts, and the limit was 2.
- Voice delay did not change (0.98 s and 0.97 s). GPU memory rose from 1.8 to about 2.5 GB.
- Numbers: `benchmarks/page_memory/RESULTS_CHAT.md`.

# First download

- `downloadModel()` in `modelLoader.ts` puts the files in the browser cache first. Only the session set-up takes a turn in `oneLoadAtATime()`.
- Voice mode now starts in 4 to 5 s during the download. Before, it took 28 s. The voice models were cached in this test.
- The model downloads one time (496 MB in total on a first visit). The next visit asks for no large file.
- "Turn off" stops the download. A download without data for 30 s stops with an error.
- One of the test runs did not become ready in 80 s. The cause is not known. The next five runs were good.

# Code

`frontend/src/lib/llm/pageReader.ts`, `pageSupport.ts`, `pageMemory.ts`, the hook in `useChat.ts`, `ReaderOffer` in `SmartMode.tsx`, `ReaderRow` in `ProfilePanel.tsx`.

# Next

1. Read only the changed part of a page again.
2. A fresh question set on pages that nobody used before.
