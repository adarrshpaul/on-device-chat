---
id: fact_replan_lessons_measured_20261122
entity: on_device_chat
property: planner_recovery
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: machine-measured on local fixtures (author wrote tasks and fixes)
implements: intention_harness2_lessons_for_widget_20261122
branch: claude/edge-memory-profiles (not merged, not deployed)
evidence: benchmarks/local_agent_tasks/RESULTS.md (section Replan + lessons)
---

# Replan and lessons: built and measured

- The planner now recovers in four ways. It opens a hidden menu or search box. It opens the right product from a list page and adds there. It asks the user when two products tie. It waits once for a late page.
- Graph memory stores lessons per page path (kind, note, wins, fails). The Profiles panel lists them and can delete them.
- Shop2 tasks (frozen before the change): deployed build 4/14, new build 21/21. Earlier suites still pass on the final build.
- Limit: I wrote tasks and fixes together. The result shows the new paths work. It is not a success rate on real shops.
- Limit: a lesson explains and records. The gain comes from the fallbacks.
- Bug found: a lesson written before a page change was lost, because the graph saves 400 ms after a write. Lessons now save at once.
