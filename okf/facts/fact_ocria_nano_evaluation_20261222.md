---
id: fact_ocria_nano_evaluation_20261222
entity: on_device_chat
property: ocr_model_candidate
layer: current
valid_from: 2026-12-22
valid_to: null
author: claude-code
trust: read of model card, LICENSE and npm metadata. Nothing downloaded or run.
---

# OCRia-nano (llamaindex/OCRia-nano): not adopted yet. It adds a capability, not speed. The licence is the blocker.

## What it is
- Document parsing pipeline of 32M parameters, in ONNX files. Text detection, a router, four text recognizers, and a table and layout model.
- It does not run alone. LiteParse (Apache-2.0, npm `@llamaindex/liteparse-wasm` 2.26.0, 23.6 MB unpacked) runs it. A browser build exists.
- The repository holds about 81 MB without images. The card says 55 MB for the full set. The card says Latin text only, with no layout model, is about 7 MB.
- The scores come from the card: ParseBench-2 63.1 and OmniParseBench 78.3. We did not reproduce them.

## What the chat does today
- The `ocr` browse action is not OCR. `agentHarness.ts` sends "see", "look", "visual" and "ocr" to `VisionService.describeVisualScene()`. That function reads DOM text, or asks Chrome's built-in AI, or builds a sentence from headings and buttons. No code reads pixels.
- The chat has no file attach control. `ProfilePanel.tsx` only imports a JSON file.
- Text that exists only inside an image, a canvas or a scanned PDF is invisible to the agent.

## Licence (OCRia-nano Model License, based on Open RAIL-M, read in full on 2026-12-22)
- Not open source. The licence bars use by any entity with revenue above US$2M in the prior year. It also bars use by any entity that raised more than US$2M. Personal use and research are free.
- The licence bars use in any product that competes with LlamaParse or LlamaCloud. That covers any service that extracts text, tables or fields from documents.
- Share-alike: copies and changes carry this licence. You must give credit and a copy of the licence. The licensor may update the model and restrict use remotely (clause 9).
- Problem for an embeddable widget: a visitor at a large company would be "using" the model in the browser. The licence does not say if it covers that visitor. Ask the licensor or a lawyer before shipping.

## Effect on speed
- None. It adds download size, CPU time and memory. It makes no existing answer faster.

## Decision
- Do not add it to the default widget. Do not download the weights without the yes of the user.
- If the user wants image text, test an option with a permissive licence first (Tesseract.js or PaddleOCR in ONNX). We did not check their licences.
- Fix the name or behaviour of the `ocr` action. Rule §7: no label for a feature that does not exist.
