# Image-text reader test: results (2026-12-22)

Test plan, pass rules and cases were frozen before any run (`PLAN.md`, `FROZEN.sha256`). Raw output: `results-tess.json`, `results-paddle.json`. Rerun: `node gen_cases.mjs` (only to rebuild the real-page images, which drift), then `node run.mjs tess` and `node run.mjs paddle`.
Machine: this Mac, headless Chromium from Playwright, WASM only, one thread, no cross-origin isolation, local server (no network delay). One run per reader. Timings come from one run, so treat a difference under 20% as noise.

## Result against the pass rules
| Rule | Tesseract.js 7.0.0 (eng, best_int) | PaddleOCR PP-OCRv6 tiny (ppu-paddle-ocr 6.12.0) |
|---|---|---|
| R1: real-page word recall >= 0.95 (20 images, 349 words) | **FAIL 0.931** | PASS 0.963 |
| R2: synthetic word recall >= 0.70 (12 images, 122 words) | PASS 0.959 | PASS 0.893 |
| R3: warm median <= 1,500 ms | PASS 36 ms (real-page images) | PASS 45 ms (real-page images) |
| R4: cold start <= 5 s and first download <= 10 MB | PASS: ready in 0.19 s, 4.46 MB sent (7.04 MB stored) | cold start PASS 0.30 s. Download **FAIL by 0.06 MB**: 10.06 MB sent (20.9 MB stored) |
| R5: longest frame gap <= 100 ms | PASS 16.8 ms | PASS 16.8 ms |

Notes on R4 for PaddleOCR: the 10.06 MB uses decimal MB (9.6 MiB, so it passes if the rule meant MiB). Most of it is the ONNX Runtime wasm file (3.7 MB sent, 14.3 MB stored). The two models and the dictionary are 6.3 MB. Round 2 (below) found that the widget loads a different ONNX Runtime version, so do not assume that any of this is shared.

## Where each reader is weak (from `rows`)
- Word recall on real pages by kind (Tesseract / PaddleOCR): headings 0.96 / 0.91 (heading 1) and 1.00 / 1.00 (heading 2); paragraphs 0.965 / 0.972; navigation strips 0.55 / 0.90.
- Tesseract reads icons as letters in navigation bars (chevrons became "v", a search icon became "QQ") and prints junk for coloured tab bars. It dropped a space in "Log in". Its output for the two Wikipedia paragraphs has stray symbols (character error 0.21 and 0.32) while word recall stayed 0.98 and 0.92. We did not check the cause. Those images include a photo next to the text.
- PaddleOCR returned **no text at all** for the 4-degree rotated line (recall 0.00). It also split one word ("Func ttions Defined"). It read the one small grey UI line (0.92 against 0.77) and the navigation strips better than Tesseract.
- Both are blind to what the picture means. They return text only, with no position that the chat can click.

## Post-hoc note (not part of the pass rules)
- In `R-python-navstrip-4` the frozen answer starts with "Skip to content", which is a visually hidden link. The image does not show it. That is a defect in my answer, not in the readers. Without that image, real-page recall is 0.938 (Tesseract) and 0.971 (PaddleOCR). The pass or fail result does not change. The frozen files were not edited.

## Deviations from PLAN.md
1. The PaddleOCR web build does not need OpenCV (it uses its own canvas processing), so `@techstark/opencv-js` and `ppu-ocv` stayed unused in the test.
2. tesseract.js 7.0.0 needs its own nested `tesseract.js-core` 7.0.0 (relaxedsimd build, 3.9 MB stored, 1.46 MB sent). My explicit install of core 6.1.2 was wrong and unused. The 4.46 MB figure is from core 7.0.0.
3. The PaddleOCR worker uses the wasm-only ONNX Runtime entry (`ort.wasm.min.mjs`) from `frontend/node_modules` (1.31.0-dev). The default entry needs a 28 MB wasm file. The test server compresses `.wasm` files with gzip, as a CDN does. I added that after the first Tesseract run. It does not change any Tesseract number because its wasm sits inside a `.js` file that was always compressed.
4. The test page also loads the Tesseract script for both readers (10.7 KB sent). I did not remove it from the PaddleOCR count.
5. The small PaddleOCR tier was not downloaded. The plan only called for it if tiny failed R1 or R2, and tiny passed both.

## What this does not show
- Photos, scans, handwriting, non-Latin scripts, text under 10 px, pages with many columns, and tables.
- Speed on a phone or on a slow CPU. Numbers come from one fast Mac.
- Anything about the licence of the model files for use inside the widget. PaddleOCR's models are Apache-2.0 according to the Hugging Face card, and the packages are MIT or Apache-2.0 according to npm. A person must still read each licence file before shipping.
- No change was made to the widget. No integration code exists.

## Round 2 (2026-12-22): rotation only
Plan: `PLAN2.md`, frozen with the rotation cases in `FROZEN2.sha256` before the run. Raw output: `results-tess-rot.json`, `results-paddle-rot.json`. Rerun: `node run.mjs tess cases/cases-T.json rot` (and `paddle`).

**Only set T ran.** The user did not approve the downloads for set P (photos) and set L (languages), so those two sets and the PaddleOCR small tier were not run. Rules P1, L1 and L2 have no result.

One synthetic line, "Press the green button to start the pump", word recall:

| Angle | 0 | 2 | 4 | 8 | 15 (not in mean) | -4 | -10 | T1 mean (needed 0.80) |
|---|---|---|---|---|---|---|---|---|
| Tesseract.js | 1.00 | 1.00 | 1.00 | 1.00 | 0.88 | 1.00 | 0.88 | **0.98, pass** |
| PaddleOCR tiny | 0.88 | 1.00 | 0.38 | 0.00 | 0.00 | 0.25 | 0.00 | **0.42, fail** |

- PaddleOCR returned no text at 8, 15 and -10 degrees. Its README says that every model tier degrades sharply past a few degrees of skew, and tells the user to deskew first (`ppu-ocv` `DeskewService`). We did not add or test a deskew step. It changes the setup after we saw the result, and it may need OpenCV.
- Both readers: warm median 25 ms (Tesseract) and 17 ms (PaddleOCR, fast because it often found nothing), longest frame gap 16.8 ms.
- This is one sentence, one font and one size. It shows a failure mode. It does not give a general accuracy number.

## ONNX Runtime in the widget
The widget loads onnxruntime-web 1.21.0 from jsDelivr (`frontend/src/lib/modelLoader.ts`, branch `claude/natural-voice-flow`). ppu-paddle-ocr 6.12.0 lists `^1.23.2` as a peer. So a PaddleOCR reader would likely need a second runtime, or a runtime upgrade that needs its own tests. The round-1 test used 1.31.0-dev. We did not test 1.21.0.
