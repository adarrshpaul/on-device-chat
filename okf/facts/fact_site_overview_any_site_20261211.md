---
id: fact_site_overview_any_site_20261211
entity: on_device_chat
property: site_overview_answer
layer: current
valid_from: 2026-12-11
valid_to: null
author: claude-code
trust: machine-confirmed (7 sites, headless Chromium)
branch: claude/edge-memory-profiles
---

# "What is this website?" gives an overview of the whole page, from the live DOM of any site

- Before: the answer listed only the viewport. It used the hero text as a title and the header links as "actions". It did not say what the site is.
- Now: `OnScreenPerception.describeSite()` (in `lib/onScreenPerception.ts`) reads only standard HTML. No site names, IDs or selectors are in the code.
  - Name: `og:site_name`, else the `<title>` part that matches the hostname. The page name is the other part.
  - What it is: the meta description, else the first long paragraph, cut at a sentence end.
  - Sections: `h2` outside nav, aside, header and footer. If there is no `h2`, it uses `h3`.
  - Menu: links in nav or header to another page, `#id` links to sections that exist, and `mailto:`/`tel:` links. Skip links, bare `#`, `javascript:` and buttons are not used. Visible links come first.
- Questions about the site ("what is this website", "what can I do here") get the overview. "What's on my screen" still describes the viewport.
- Test: `benchmarks/local_agent_tasks/test_overview_any_site.mjs` injects the build into Wikipedia, MDN, python.org, Books to Scrape, example.com and 2 local test sites. Each answer used that page's own text.
- Routines: `workflowStore.getWorkflowsForOrigin()` shows one routine per name. Saved copies with the same name stay stored but are not shown. Live portfolio with 3 seeded copies: 7 routines and 3 copies before the fix, 5 routines and 1 copy after.
- The "New message" chip is sticky inside the message list. Before, it covered the site chip on desktop and mobile. Now it stays in the list (`test_site_overview.mjs`).
