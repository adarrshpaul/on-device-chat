---
id: fact_real_site_probe_diagnosis_20261122
entity: on_device_chat
property: generality_on_real_sites
layer: current
valid_from: 2026-11-22
valid_to: null
author: claude-code
trust: machine-measured on 3 public test sites (rules only, no model)
branch: claude/edge-memory-profiles (not merged, not deployed)
evidence: benchmarks/local_agent_tasks/RESULTS.md (section Real public sites)
---

# Diagnosis: the gap was page perception and verification, not the references and not the model

- User question (2026-11-22): is the problem my input (references) or the model? Evidence says neither is the main cause.
- The model: real Gemini Nano understood simple wording (18/21 task runs, 1.6 s per request).
- References: harness2, awesome-agent-harness and the Nano repo target coding agents or model setup. They gave method ideas. None covers reading messy real pages.
- The cause: my fixtures used clean HTML, so real-page failures stayed hidden. On 3 real public test sites the first harness passed 10/16. After 4 fixes it passed 24/24.
- Fixes: JS links with href="#", icon-only buttons, anchors without href, and stronger verification (ads change pages and URLs, and can contain the search word).
- webSLM (vishalmysore/webSLM): a build pipeline that compiles small models for WebLLM. It is not a harness. The repo has no licence. Not used.
- Research (search, not fully read): compact accessibility-tree input suits weaker models. Whether planning or grounding limits an agent depends on how many candidate elements the model sees.
- Open: login-gated sites, iframes, shadow DOM, canvas, phones. Some sites block automation with bot challenges (opencart demo, nopcommerce demo): do not bypass.
