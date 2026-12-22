---
type: Fact
title: Page memory in the browser, after a review of NeuralSplice
author: claude-code
layer: current
valid_from: 2026-12-22
status: used by the chat since 2026-12-22, see fact_page_reader_in_chat_20261222.md
---

# What NeuralSplice is

NeuralSplice (joshuaswarren/neuralsplice, Apache-2.0) connects desktop engines such as llama.cpp and vLLM. It does not run in a browser.
A user with a local server can use it behind one local address. We took two ideas and wrote our own browser code. We copied no code.

# Results

- **Page memory works.** The model reads the page one time. Each question starts from that state.
  Qwen3.5-0.8B gives the first word after 41 ms (1,083 ms before). LFM3-1.7B: 77 ms (2,427 ms before). The number of right answers is the same.
- **Drafts from the page text do not help.** They were slower on both models. They are off.
- Code: `frontend/src/lib/llm/pageMemory.ts`. Test: `frontend/tests/test_page_memory.mjs`. Numbers: `benchmarks/page_memory/RESULTS.md`.

# Constraint

Qwen3.5 and LFM3 have rolling state. It cannot be cut back. The code never changes a state in place. It uses the older state for a step back.

# Next (not built)

1. Read the page in the background when a model is loaded. Read again when the page changes.
2. Rules answer first. Qwen answers only when the rules find nothing.
3. Show a model answer only when its names and numbers are in the page text.
4. Measure GPU memory together with Whisper and Kokoro.
