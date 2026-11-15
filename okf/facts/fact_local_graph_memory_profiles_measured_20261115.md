---
id: fact_local_graph_memory_profiles_measured_20261115
entity: on_device_chat
property: local_memory_profiles_web_tasks
layer: current
valid_from: 2026-11-15
valid_to: null
author: claude-code
trust: machine-measured (local fixtures, see limits)
implements: intention_local_graph_memory_profiles_20261115
branch: claude/edge-memory-profiles (not merged, not published, not deployed)
evidence: benchmarks/local_agent_tasks/RESULTS.md, benchmarks/local_agent_tasks/results/*.json
---

# Graph memory (GrafeoDB), profiles and a verified web-task planner: built and measured

## What exists now (branch only)
- `frontend/src/lib/memory/`: `grafeoLoader.ts` (lazy, URL-based, IIFE-safe), `graphCore.ts` (GQL schema Page/NAV/Routine,
  ANY SHORTEST path, routines), `graphMemory.ts` (one DB per profile, signed snapshot in IndexedDB `eo_graph_memory`),
  `profileStore.ts` (IndexedDB `eo_profiles`), `localData.ts` (registry of ALL widget stores, export/import, delete one
  profile, delete all), `sensitive.ts` (refuses card numbers/passwords in profile text).
- `frontend/src/lib/webTask/`: `intents.ts` (goal -> steps: search, filter, addToCart, remove, navigate, create, type,
  click/run, pay=refuse), `dom.ts` (live-DOM targets, page-signature verification), `planner.ts` (runs steps, saves a
  continuation in sessionStorage across full page loads, uses graph path for pages not linked here), `recorder.ts`
  (records page + links after the user opened the widget once on the site. Read-only explorer of up to 20 same-origin
  pages with risky links skipped).
- `ProfilePanel.tsx` (menu: "Profiles & memory"), mobile CSS (16px inputs, 44px icon buttons on touch, 42dvh panel while
  a task runs). Old stores (sessions, recipes, workflows, evals, voice dictionary) now close on `versionchange` so
  "delete all" really removes them.
- Build: `scripts/copy-grafeo.mjs` copies @grafeo-db/wasm-lite 0.6.2 + Apache-2.0 LICENSE/NOTICE to `dist/grafeo/`.
  Widget 792 KB -> 824 KB. Grafeo 4.1 MB raw / 1.4 MB gzip, fetched only on first memory use.

## Measured (Playwright, headless Chromium, 2026-11-15)
- Frozen set, local fixtures (shop + Monaco IDE): deployed build 2/22, new build 33/33 (tuned while watching these).
- Held-out set (12 tasks, frozen before any run): deployed 1/12. New build FIRST run 10/12
  (H1 PASS, H2 PASS, H3 PASS, H4 PASS, H5 PASS, H6 FAIL remove-not-supported, H7 PASS, H8 PASS, H9 PASS, H10 PASS,
  H11 FAIL "proceed to" not parsed, H12 PASS-by-luck: old pipeline did not type the card). After 3 general fixes: 36/36
  (not held out any more). I deleted the first-run JSON by mistake. The lines above are from its console output.
- Profiles/memory browser test: 12/12 (engine loads, persistence across reloads, routine saved + re-run, profile
  isolation, signed export, secret refused, delete-all leaves 0 widget DBs and 0 eo_/g4_ keys, host keys kept,
  missing engine -> "Graph memory unavailable: <reason>").
- Mobile 375x812 and 360x640: input 14->16 px, buttons <32 px 20->8 of 24, panel while running 75%->43%,
  cart task on phone FAIL->PASS. 8 text chips are still <32 px.
- Portfolio (local dist of portfolio-showcase, widget swapped by route): deployed 4/8, new 8/8 + engine loads from
  `assets/on-device-chat/0.5.0/grafeo/` (P5). `loadOnDeviceChat()` + `EdgeOperator.open()` unchanged.
- Existing `npm test` suite passes. New `npm run test:memory` (graph core 13, intents 22, sensitive 12, registry) passes.

## Review fixes (second commit, same day)
- The planner never takes phrases that the older gates own (theme, tour, scroll top/bottom, on-screen questions, help).
  Bare "find X" is no longer a search step. 11 old phrases: planner took 0, page effects same as the deployed build.
- Every planner action now runs `SafetyGate.runPreHooks` (permission mode) and `checkAndConfirm` (irreversible gate).
  plan_only blocked add-to-cart, filter, create file and search, with the reason shown.
- The explorer fetches only links with no query string and no action words (add, buy, order, subscribe, confirm ...).
  Page keys drop parameters that can carry secrets (token, session, code, email, reset ...).
- Golden-path e2e on the demo page still passes (cart 0 -> 2). All suites re-run on the final build: same numbers.

## Limits (do not overclaim)
- The profile export holds the snapshot key. The signature detects a damaged file. It does not stop a person who edits it.
- An imported routine whose name equals a typed goal runs instead of the planner's own parse of that goal.
- Mobile numbers come from Chromium with iPhone emulation. WebKit/iOS Safari was not run (Playwright needs webkit-2370).
- Planner turns are not saved to sessionStore, so they do not show in Session History.
- No model decided any of these steps: rule planner over the live DOM. Liquid/Nano were not in the runs.
- Fixtures are mine. Amazon.com and a real IDE product were NOT tested (embed-only scope. Cross-origin impossible).
- Continuation is lost if a page load takes > 4 s after the click (the plan then stops. It does not fake success).
- All profiles share chats, workflows and voice words. Only preferences + graph memory are per profile.

## Harness patterns applied (from AutoJunjie/awesome-agent-harness)
Fewer expressive tools (9 step kinds), progressive disclosure (graph lookup -> bounded read-only explore), proof of work
(page-signature check after every action. No "page changed" claim from overlay mutations), human approval gates
(SafetyGate + hard refusal of pay/card fields), memory that learns (page map + routines per profile), recovery
(continuation across page loads, 6-hop limit, explicit stop message). Multi-agent orchestration does not apply here.

## Not done
- §8 TrustMRR / startups.rip check: not run. This is an increment of an existing project, not a new idea.
- Publishing to npm, deploying, changing paulcreates.online: NOT done. Needs user approval. Deploy needs
  `dist/grafeo/` copied next to the widget in the portfolio's `public/assets/on-device-chat/0.5.0/`.
