---
id: intention_local_graph_memory_profiles_20261115
entity: on_device_chat
property: local_memory_and_profiles
layer: current
valid_from: 2026-11-15
valid_to: null
author: claude-code
trust: plan (not yet measured)
branch: claude/edge-memory-profiles (worktree ../gemma4-chat-agent-wt-memory, base 69abfa7)
---

# Plan: local graph memory (GrafeoDB), user profiles, real multi-page tasks, mobile UI

## Scope limits (unchanged, see fact_runtime_scope_embed_widget_only_20261101)
- The widget drives only the same-origin page that embeds it. "Amazon" and "an in-browser IDE" are tested
  as LOCAL FIXTURES (a multi-page shop, a Monaco-based IDE page). The task table must label them as fixtures.
- Model policy: on-device only. Each run records which component decided (keyword heuristic, Liquid, memory).

## GrafeoDB check (2026-11-15)
- Licence Apache-2.0 (repo, @grafeo-db/wasm, @grafeo-db/wasm-lite, @grafeo-db/web, all 0.6.2).
- Browser: yes, wasm-pack "bundler" build, data in the WASM heap; persistence = exportSnapshot -> IndexedDB.
- Size: full 6.1 MB (2.06 MB gzip); lite (GQL only) 4.1 MB (1.4 MB gzip). Widget today: 792 KB min.
- Lite has GQL, params, snapshots (also signed), asOf. Lite has NO textSearch / vectorSearch / hybridSearch.
- Node test: INSERT + MATCH path query + snapshot round trip work (0.6.2).
- The standalone widget is an IIFE, so the wasm cannot be imported by the bundler. Decision: ship
  `grafeo/` (lite bg.js + bg.wasm + LICENSE/NOTICE) as a separate asset and load it lazily by URL on the
  first memory read/write. Never in the initial bundle.

## What GrafeoDB adds over IndexedDB alone
- Multi-hop queries: shortest known click path from the current page to a target page
  (Page)-[:NAV {label}]->(Page), and "which page has an action like X" across the site map.
- Routines linked to the pages where they start and the actions they use; success/failure counts per edge.
- asOf: what the map looked like before a run (debug of a bad learned edge).
- It does NOT replace IndexedDB: durability comes from a signed snapshot in IndexedDB (key also in IndexedDB).
  Text matching uses GQL string predicates + JS scoring, because lite has no BM25.
- If the wasm fails to load, the widget says "Graph memory unavailable: <error>". No silent fallback (§7).

## Architecture
1. `lib/memory/grafeoLoader.ts` lazy loader (URL-based, IIFE-safe), `graphMemory.ts` (page map, nav edges,
   actions, routines; signed snapshot per profile).
2. `lib/memory/profileStore.ts` profiles (name, preferences), active profile; one `localDataRegistry`
   that knows EVERY local store (sessions, recipes, workflows + its localStorage keys, voice dictionary,
   eo_perm:*, graph snapshot) so export and delete reach all of them.
3. Recorder: on each page load and each successful click, record page + outgoing same-origin links (from live
   DOM only, §9) and the transition that happened.
4. Planner gate in predictText: "go to / open <X>" when X is not on the current page -> graph path -> click the
   first hop; continues after navigation with navPersistence (sessionStorage).
5. Safety unchanged: pay/checkout/delete need confirmation; card/password fields are never typed by the agent.
6. UI: Profile panel (create, switch, export JSON, delete everything); mobile = full-height sheet, 44px targets.

## Delta table
| Current state | Event | Target state | Facts invalidated |
|---|---|---|---|
| No profiles; data spread over 5+ stores, no export/delete | add profileStore + registry | profiles with export + full delete | none |
| No cross-page memory; nav only within current DOM | add Grafeo graph memory + recorder | known click paths across pages | none |
| Tests use single-page demo | add shop + IDE fixtures + frozen task list | measured before/after table | none |
| Mobile layout unmeasured on 375x812 | measure + fix | measured mobile checks | fact_live_ux_walkthrough_v050 (mobile overflow) if fixed |

## Test set (frozen in benchmarks/local_agent_tasks/tasks.json, sha256 in FROZEN.sha256)
Shop fixture (S1-S6), IDE fixture (I1-I4), memory/profile (M1-M3), portfolio + mobile (P1-P3).
Baseline = 69abfa7 (the commit whose dist sha256 cbc3eca77b9b is deployed). After = this branch.
