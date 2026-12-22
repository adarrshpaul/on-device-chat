---
type: Fact
title: Review of the npm package, the GitHub repo and the demo site
author: claude-code
layer: current
valid_from: 2026-12-22
status: 1, 3, 4, 5, 6, 7 and 8 fixed on claude/natural-voice-flow, not pushed; 2 and 9 open
---

# Findings, most important first

1. The script tags in both READMEs return 404. The npm page points to 0.2.0 (no such file). GitHub points to 0.4.0 (never published). 0.3.0 works.
2. agent.paulcreates.online (the demo link in the README) has an old build. Its code has the guide that sends to `/api/vega/route`. The fix `fcdd7b4` is not there and not on `main`.
   The sending was not tested on that site. npm 0.3.0 and 0.4.0-next.2 do not have this code.
3. CI fails before the first test. It uses Node 20, and the test scripts need `--experimental-strip-types` (Node 22 or later). Lint (28 errors) fails next.
4. LICENSE stops at section 6 and is not the full Apache-2.0 text. GitHub shows "Other".
5. README claims without evidence: "Vega Reflex (<5ms)", "Zero flaky automation steps", "Zero Data Egress Guarantee" (Chrome speech sends audio to Google). The model sizes are old.
6. `EdgeOperator.version` in npm 0.3.0 gives "0.2.0".
7. A clean install of 0.3.0 with React uses 959 MB. The largest part is onnxruntime-node (288 MB), which a browser widget does not use.
8. 0.5.0 would be 11 MB unpacked (0.3.0: 4.2 MB). The same 1 MB bundle is in the package three times.
9. `main` is 100 commits or more behind `claude/natural-voice-flow`. No release, no topics, no homepage on GitHub. Seven prompt files (`claude_*.md`) are in the public root.

# Release hold

TASK-120 is still "submitted" on the board, and `benchmarks/product_path/RESULTS.md` does not exist.
A related A/B run is in `benchmarks/harness_ab/` (0.3.0: 29 of 45, 0.4.0: 32 of 46). It used a remote model. No run compares 0.5.0.

# What was fixed on 2026-12-22

- Script tags use `on-device-chat@0`. The address works now (0.3.0) and after the next release.
- CI and publish build before the tests, and CI uses Node 24. Lint has 0 errors. Not proven on GitHub: CI runs only on `main` and on pull requests.
- The version comes from `package.json` at build time. LICENSE has the full text in both folders.
- No runtime dependencies. The AI libraries load from jsDelivr when a model starts. `configureModelLoader()` accepts an import function, for apps that must not use a CDN.
  This changes how npm users get these libraries. Before, their bundler included them.
- Clean install with React: 959 MB before, 17 MB now. Package: 8.3 MB unpacked, 2.5 MB download. The names `on-device-chat.min.js` and `gemma4-agent.min.js` are no longer in the package.
- `tests/test_package.mjs` stops a release with a bad README link, a wrong version, a new dependency or a second bundle.
- Checked in Chrome from the packed file: Vite app, webpack app and script tag. No page errors.

# Also found and fixed

- `VisionService.analyzeImage()` could download Xenova/moondream2 with no permission. It is now off by default.
  When no model can read the image, it said "Visual image inspected". It now says that it could not read the image.
- `test_cross_application_ui_consistency.mjs` wrote three screenshots into the Antigravity `brain` folder on each run. It now uses the temporary folder.
- README said that `mode: 'auto'` is always on the device. With a Gemini API key, `auto` uses the Google cloud. The README now says so.
