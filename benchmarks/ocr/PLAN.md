# Image-text reader test: Tesseract.js vs PaddleOCR (PP-OCRv6 tiny) in Chromium

Written 2026-12-22 BEFORE any reader ran on the cases. Frozen with `FROZEN.sha256` (this file, `gen_cases.mjs`, `cases/cases.json`).

## Question
Can an opt-in, permissively licensed reader let the chat read text that exists only in pixels (images, canvas, screenshots), at a size and speed that fits a browser widget? OCRia-nano is not run (licence, see okf/facts/fact_ocria_nano_evaluation_20261222.md).

## Readers
| Id | Package and licence | Files at run time |
|---|---|---|
| tess | tesseract.js 7.0.0 (Apache-2.0), tesseract.js-core 6.1.2 (Apache-2.0), eng.traineddata best_int from @tesseract.js-data/eng 1.0.0 (MIT) | core wasm.js about 4.0 MB, traineddata about 3.0 MB |
| paddle | ppu-paddle-ocr 6.12.0 (MIT), ppu-ocv 4.0.1 (MIT), opencv-js 5.0.0 (Apache-2.0), onnxruntime-web (MIT, already installed in frontend). Models PP-OCRv6 tiny from snowfluke/ppu-paddle-ocr-models (Apache-2.0) | det 1.8 MB, rec 4.5 MB, dict 27 KB, plus opencv-js and the ORT wasm |
The optional second tier (PP-OCRv6 small, 31 MB) is downloaded only if tiny fails rule R1 or R2.

## Cases (`gen_cases.mjs`)
- Set R: 20 element screenshots from real pages at 1280 px width, device scale 1. Four sites (paulcreates.online, Wikipedia PLC article, MDN HTML page, python.org). Per site: first visible h1, first visible h2 in the page body, two paragraphs of 80-500 characters outside nav, header, footer and aside, one nav strip. The answer is the element's `innerText`.
- Set S: 12 SYNTHETIC images drawn on a canvas (large bold, small gray UI text, low contrast, rotated 4 degrees, blur and noise, gradient background, button, italic serif, monospace code, three-line paragraph, prices, spaced capitals). The answer is the string drawn. Synthetic images are easier than real photos in some ways and harder in others. They do not stand for photos.
- Not covered: photos of scenes, handwriting, scanned pages, non-Latin text, text smaller than 10 px.

## Measures (per reader)
- Word recall: lowercase, split on non letters and digits, multiset overlap divided by answer word count. Summed over each set (not averaged per image).
- Character error rate: Levenshtein on lowercase text with collapsed white space, divided by answer length. Mean over images.
- Warm time: median ms per image over all cases, after one warm-up image. Cold start: ms from page load to ready, then first image ms.
- Download: bytes of every file the page fetched for the reader (the local server counts them).
- Main thread: longest gap between animation frames during a whole batch (60 Hz is 17 ms). Both readers run in a Web Worker.
- Machine: this Mac, headless Chromium from Playwright, WASM only (no WebGPU claims).

## Pass rules (fixed now)
- R1: set R word recall >= 0.95.
- R2: set S word recall >= 0.70.
- R3: warm median <= 1,500 ms per image on set R.
- R4: cold start <= 5,000 ms, and first-use download <= 10 MB.
- R5: longest frame gap during a batch <= 100 ms.
A reader that passes all five is a candidate for an opt-in prototype. The result for this test does not say it works on photos or other languages.
