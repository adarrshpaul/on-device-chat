---
id: intention_harness2_lessons_for_widget_20261122
entity: on_device_chat
property: harness_gaps
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: plan (README of google-research/harness2 read, paper arXiv 2610.14224 NOT read)
---

# Harness2 (google-research/harness2, Apache-2.0): what fits the widget, what we lack

## Fact: the code does not embed
Harness2 is Python 3.12 on Linux. Its executors are OpenCode and Codex. Its models run on Vertex AI.
Its benchmarks are JobBench, LAB and WorkBuddy-Bench. It cannot run in a page. We take the method, not the code.

## Method that fits
- Task level: Propose, Probe, Compose. Browser version: probe = dry run. Find each step target on the live DOM
  and click nothing. Compose the plan whose steps all resolve. A real second run would add to the cart twice.
- Harness level: a persistent improvement store with evidence-backed lessons. Browser version: (:Lesson) nodes
  linked to (:Page) in the graph. Today the graph stores pages, links and winning routines. It stores no failures.
- Offline use: run its loop on our frozen tasks with a strong model to propose harness edits. Measure on held-out tasks.

## Gaps seen in our own evidence (2026-11-15 runs)
1. The planner stops at the first failed step. It does not replan.
2. The planner never asks the user when two products match.
3. No model decides in most visits (rule planner, keyword gates). Nano needs Chrome flags. Liquid is opt-in, 760 MB, WebGPU.
4. Suggestion chips show poor generated names ("Play Game Autopilot", "Add cart to Cart" on a shop page).
5. Known UX defects from fact_live_ux_walkthrough_v050_20261031 are not all closed.
6. All task numbers come from fixtures that we wrote. No real-site measure exists. Scope is embed-only.
