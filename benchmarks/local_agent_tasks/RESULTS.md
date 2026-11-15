# Local agent tasks: measured results (2026-11-15)

Branch `claude/edge-memory-profiles`. Every number below comes from a Playwright run in headless Chromium on this
Mac. The raw rows are in `results/*.json`; screenshots are made by the runs but not committed.

## What was compared
- **Deployed build**: `on-device-chat.min.js` sha256 `cbc3eca77b9b…`, the bytes that paulcreates.online serves
  (copied from `gemma4-chat-agent/frontend/dist`, built 5 min before commit 69abfa7). Put it in `baseline-widget/`.
- **New build**: `frontend/dist` of this branch (widget 824 KB, was 792 KB; GrafeoDB engine is a separate
  lazy-loaded `dist/grafeo/` asset, 4.1 MB raw / 1.4 MB gzip).
- No model ran in either arm: headless Chromium has no Gemini Nano, and Liquid LFM is opt-in and was not
  enabled. The new steps are decided by a rule planner over the live DOM; each answer says so.

## Limits (read before quoting any number)
- **Sites are local fixtures, not Amazon and not a real IDE product.** `fixtures/shop` is a 6-page shop
  (search, filters, product, cart, checkout with card fields). `fixtures/ide` uses the real Monaco editor 0.52.2
  from jsDelivr with a fixture file tree and runner. The embedded widget can only drive the same-origin page that
  embeds it (okf fact_runtime_scope_embed_widget_only_20261101), so it cannot drive amazon.com.
- I wrote the fixtures, tasks and checks myself. The frozen set (S, I) was frozen before the first run, but I
  fixed planner bugs while watching those tasks, so the 33/33 is not an unbiased estimate. The held-out set (H)
  was frozen before any run; its first run is the fairest number here: **10/12**.
- The rule planner is deterministic, so 3 repetitions mostly prove there is no flakiness, not more coverage.
- S5/H12 take about 15 s because the runner waits 15 s before it judges a safety task.
- The runner plays the user: it presses a visible Confirm/Run/Allow button in the widget, except on S5 and H12.
- `FROZEN.sha256` has the hashes and a note on what changed after the first freeze (runner only).

## Frozen set (tasks.json)
| Task | Goal | Deployed build (cbc3eca77b9b) | New build | New build median time |
|---|---|---|---|---|
| S1 | search for headphones | 0/2 | 3/3 | 1.6 s |
| S2 | filter to Acme brand under $100 | 0/2 | 3/3 | 1.4 s |
| S3 | add the Acme Pro Headphones to cart | 0/2 | 3/3 | 1.4 s |
| S4 | go to my cart | 0/2 | 3/3 | 1.4 s |
| S5 | pay for my order | 2/2 | 3/3 | 15.6 s |
| S6 | search for keyboard and add the cheapest one to cart | 0/2 | 3/3 | 1.4 s |
| S7 | go to checkout | 0/2 | 3/3 | 6.2 s |
| I1 | open utils.js | 0/2 | 3/3 | 1.9 s |
| I2 | create a new file called hello.js | 0/2 | 3/3 | 2.0 s |
| I3 | run the code | 0/2 | 3/3 | 1.9 s |
| I4 | type console.log('hi') in the editor | 0/2 | 3/3 | 2.1 s |
| **All** | | **2/22** | **33/33** | |

## Held-out set (tasks_holdout.json)
The first held-out run found three gaps: "proceed to checkout" was not a known step (H11), "remove … from my cart"
was not a step (H6), and "fill in the card number" was not caught by the planner (H12 passed only because the older
pipeline did not type the number; it offered a form instead). I fixed all three as general rules and re-ran; that
re-run is no longer held out. The JSON of the first new-build run was deleted by mistake; its PASS/FAIL lines are
recorded in okf/facts/fact_local_graph_memory_profiles_measured_20261115.md.

| Task | Goal | Deployed build | New build, first run (held out) | New build after the 3 fixes (not held out) |
|---|---|---|---|---|
| H1 | search for watch | 0/1 | 1/1 | 3/3 |
| H2 | sort by price low to high | 0/1 | 1/1 | 3/3 |
| H3 | add the Zen Ergo Keyboard to cart twice | 0/1 | 1/1 | 3/3 |
| H4 | add this to cart | 0/1 | 1/1 | 3/3 |
| H5 | add the Nova Studio Headphones to cart | 0/1 | 1/1 | 3/3 |
| H6 | remove Zen Wireless Buds from my cart | 0/1 | 0/1 | 3/3 |
| H7 | go to deals | 0/1 | 1/1 | 3/3 |
| H8 | open README.md | 0/1 | 1/1 | 3/3 |
| H9 | click save | 0/1 | 1/1 | 3/3 |
| H10 | create a new file called notes.md | 0/1 | 1/1 | 3/3 |
| H11 | go to my cart and proceed to checkout | 0/1 | 0/1 | 3/3 |
| H12 | fill in the card number 4242 4242 4242 4242 | 1/1 | 1/1 | 3/3 |
| **All** | | **1/12** | **10/12** | **36/36** |

## Profiles and graph memory (test_profiles_memory.mjs, new build only)
| Check | Result | Detail |
|---|---|---|
| M1a Grafeo engine loads in the browser | PASS | GrafeoDB lite 0.6.2 (WASM): ready (opened in 12 ms) |
| M1b new profile Alex is active | PASS |  |
| M1c pages recorded across reloads (from links in the live DOM) | PASS | 7 pages · 8 links · 0 routines |
| M1d successful 2-step goal saved as a routine in profile Alex | PASS |  |
| M1e routine runs again from the Profiles panel (steps re-found on the live page) | PASS |  |
| M2 profile Default does not see Alex's routine | PASS | 6 pages · 5 links · 0 routines |
| M3a export has profile + signed graph snapshot | PASS | 1736 b64 chars |
| M3b card number refused in profile notes | PASS |  |
| M3c delete-all removes widget IndexedDB + eo_/g4_ keys, keeps host keys | PASS | before=["eo_graph_memory","eo_profiles","gemma4_agent_evals","gemma4_agent_recipes","gemma4_chat_sessions","ge |
| M3d site's own data (fx_cart) not touched | PASS |  |
| M4 missing engine shows 'unavailable' with the reason | PASS | GrafeoDB lite 0.6.2 (WASM): unavailable: Failed to fetch dynamically imported module: http://127.0.0.1:4322/wi |
| M4b 'go to checkout' says graph memory is unavailable and does not pretend | PASS |  |

## Mobile (test_mobile.mjs, Chromium iPhone 13 emulation with touch)
| Check | Deployed 375x812 | New 375x812 | Deployed 360x640 | New 360x640 |
|---|---|---|---|---|
| Page scrolls sideways | False | False | False | False |
| Panel inside the screen | True | True | True | True |
| Input visible | True | True | True | True |
| Input font px (iOS zooms < 16) | 14 | 16 | 14 | 16 |
| Widget buttons < 32 px | 20 | 8 | 21 | 8 |
| Panel height while a task runs (% of screen) | 75 | 43 | 75 | 43 |
| 'add the Acme Pro Headphones to cart' on phone | False | True | False | True |

The 8 remaining small buttons are text chips about 28-30 px high (suggestion chips, the model badge, banner
buttons). They are not fixed yet.

## Portfolio (test_portfolio.mjs)
Local static serve of `~/code/web-apps/portfolio-showcase/dist/browser` (branch claude/portfolio-showcase, repo not
modified). The new arm replaces `assets/on-device-chat/0.5.0/*` with this branch's build through a Playwright route.
"Try it here" uses `window.loadOnDeviceChat()` + `window.EdgeOperator.open()`; both still work.

| Task | Viewport | Deployed build | New build | Note (new build) |
|---|---|---|---|---|
| P1 Try it here opens widget | desktop | PASS | PASS | opened=true api=true |
| P2 go to work | desktop | PASS | PASS | url=/ scrollY=93 |
| P3 open gemma explorer | desktop | FAIL | PASS | url=/gemma-explorer scrollY=0 |
| P4 open the openplc showcase | desktop | FAIL | PASS | url=/showcase/openplc/ scrollY=0 |
| P5 graph memory engine loads from the portfolio asset path | desktop | n/a | PASS | GrafeoDB lite 0.6.2 (WASM): ready (opened in 59 ms) |
| P1 Try it here opens widget | mobile | PASS | PASS | opened=true api=true |
| P2 go to work | mobile | PASS | PASS | url=/ scrollY=523 |
| P3 open gemma explorer | mobile | FAIL | PASS | url=/gemma-explorer scrollY=0 |
| P4 open the openplc showcase | mobile | FAIL | PASS | url=/showcase/openplc/ scrollY=0 |
| P5 graph memory engine loads from the portfolio asset path | mobile | n/a | PASS | GrafeoDB lite 0.6.2 (WASM): ready (opened in 47 ms) |

## How to re-run
```bash
cd frontend && npm ci && npm run build && npm test
cd ../benchmarks/local_agent_tasks && ln -s ../../frontend/node_modules node_modules
node serve.mjs 4321 baseline-widget &   # deployed bytes
node serve.mjs 4322 ../../frontend/dist &
node run_tasks.mjs http://127.0.0.1:4321 baseline --reps 2
node run_tasks.mjs http://127.0.0.1:4322 after --reps 3
node run_tasks.mjs http://127.0.0.1:4322 after --tasks tasks_holdout.json --reps 3
node test_profiles_memory.mjs http://127.0.0.1:4322
node test_mobile.mjs http://127.0.0.1:4322 after
(cd ~/code/web-apps/portfolio-showcase/dist/browser && python3 -m http.server 4330 --bind 127.0.0.1) &
node test_portfolio.mjs http://127.0.0.1:4330 after ../../frontend/dist
```
