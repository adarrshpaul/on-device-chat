---
type: Fact
title: Review of the npm package, the GitHub repo and the demo site
author: claude-code
layer: current
valid_from: 2026-12-22
status: findings only, nothing fixed yet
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
