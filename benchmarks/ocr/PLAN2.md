# Round 2: photos, rotation, other languages (Tesseract.js 7.0.0 vs PaddleOCR PP-OCRv6 tiny)

Written 2026-12-22 BEFORE the new files were downloaded and before any reader ran on them. Rules are fixed here. Round 1 files stay unchanged (`PLAN.md`, `FROZEN.sha256`). Round 2 files are frozen in `FROZEN2.sha256` before the first run.

## Why
Round 1 left three open questions: photos, rotated text (PaddleOCR returned nothing at 4 degrees) and languages other than English.
Also found while reading the widget code: it loads onnxruntime-web 1.21.0 from jsDelivr (`modelLoader.ts`). ppu-paddle-ocr needs ^1.23.2. So the widget's ONNX Runtime file is probably NOT the file the round-1 test used. Round 1 note "about 6.3 MB extra if the widget shares the file" is therefore unverified and likely wrong. Round 2 reports the full download.

## Sets
- **P (photos):** 9 CC0 photographs of signs with Latin-script text, from Wikimedia Commons (thumbnails 1000 px wide). The answer is the text I read from each photo, written after I look at it and before any run. I write only text that a person can read at full size. Where I am unsure of a word I leave it out of the answer.
- **T (rotation):** one English line of 8 words drawn at 0, 2, 4, 8, 15, -4 and -10 degrees on white (7 images, synthetic).
- **L (languages):** synthetic canvas images, 2 short sentences each, in French, German, Spanish, Russian, Japanese, Arabic and Hindi (14 images). System fonts. The answer is the string drawn.
- Tesseract runs L with the matching language only (`fra`, `deu`, `spa`, `rus`, `jpn`, `ara`, `hin`, best_int). P and T use `eng` (P Catalan and French signs use `eng` too, and also a `fra` pass for the French sign). PaddleOCR uses the same tiny model for everything.

## Measures
- Set P and T: word recall (same code as round 1). Set L: character recall (multiset of non-space characters, lowercased), because Japanese has no spaces. Also character error rate as in round 1.
- Cost: warm median ms, ready time, bytes sent and stored, longest frame gap. Same server and same browser as round 1.

## Pass rules (fixed now)
- P1: set P word recall >= 0.60.
- T1: mean word recall over the angles 0, 2, 4, 8, -4 and -10 degrees >= 0.80. The 15 degree image is reported but not in the mean.
- L1: character recall >= 0.80 in EACH of the 7 languages.
- L2 (Tesseract only): extra download per language <= 3 MB sent.
- C1: warm median <= 1,500 ms and longest frame gap <= 100 ms on every set.
A reader passes round 2 only if it passes P1, T1, L1 and C1.

## Contingent step
If PaddleOCR tiny fails P1, T1 or L1, run PP-OCRv6 small (det 9.9 MB, rec 21.2 MB, dictionary 0.1 MB, from huggingface.co/snowfluke/ppu-paddle-ocr-models, Apache-2.0) on the same files. Not before.

## Not covered
Phones, slow CPUs, handwriting, scans, tables, text under 10 px, scripts beyond the seven above, signs in non-Latin scripts.
