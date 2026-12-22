---
id: fact_ocr_reader_test_20261222
entity: on_device_chat
property: image_text_reader_candidates
layer: current
valid_from: 2026-12-22
valid_to: null
author: claude-code
trust: measured on one Mac in headless Chromium, one run per reader, 32 images. Files in benchmarks/ocr.
---

# Two permissive image-text readers tested. Neither is ready to ship. Round 2 makes Tesseract.js the better start.

## Method
- The plan, the pass rules and the images were frozen before the first run (`benchmarks/ocr/PLAN.md`, `FROZEN.sha256`).
- 20 real-page element images from 4 sites. 12 synthetic images. The synthetic set does not stand for photos.
- Both readers ran as WASM, one thread, with no cross-origin isolation.

## Result
- Tesseract.js 7.0.0, English best_int: real-page word recall 0.931, synthetic 0.959, warm median 36 ms, 4.46 MB sent. It fails the 0.95 rule on real pages. It reads icons as letters and fails on coloured tab bars.
- PaddleOCR PP-OCRv6 tiny (ppu-paddle-ocr 6.12.0): real-page recall 0.963, synthetic 0.893, warm median 45 ms, 10.06 MB sent. It fails the 10 MB rule by 0.06 MB. The ONNX Runtime wasm file is 3.7 MB of that. The models are 6.3 MB.
- PaddleOCR returned no text for a line rotated by 4 degrees. Tesseract read it.
- Both kept the main thread free: the longest frame gap was 16.8 ms.

## Round 2: rotation (7 synthetic images)
- Mean word recall over small angles: Tesseract.js 0.98, PaddleOCR tiny 0.42. The frozen rule needs 0.80.
- PaddleOCR returned no text at 8, 15 and -10 degrees. Its README says to deskew first. We did not test a deskew step.
- The widget loads onnxruntime-web 1.21.0. ppu-paddle-ocr needs 1.23.2 or later. So the download is probably not shared.
- Photos and languages did not run. The user did not approve the downloads.

## Meaning
- The speed is not the problem. Each image took well under 0.3 s.
- Size, rotated text and photos are the open questions. The test did not cover photos, scans, handwriting or non-Latin text.
- Neither reader gives positions that the chat can click. They give text only.

## Next, if the user wants it
- Test photos and languages. The plan is in `benchmarks/ocr/PLAN2.md`. It needs downloads that the user has not approved.
- Then build an opt-in prototype, clearly labelled, behind a switch that is off by default.
- Rename or fix the `ocr` browse action, which does not read pixels today (see `fact_ocria_nano_evaluation_20261222`).
