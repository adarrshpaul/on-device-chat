---
type: intention
title: Plan for shopping and travel sites
layer: current
valid_from: 2026-12-22
author: claude-code
---

# Site status (checked 2026-12-22)

| Site | What we found | Action |
|---|---|---|
| ixigo | `llms.txt` permits agent search, and agent booking with user approval | Supported and tested |
| Amazon.in | `robots.txt` blocks Claude agents by name | Not tested |
| Flipkart | Consumer terms forbid robots and other automatic devices | Not tested |
| Myntra, MakeMyTrip, IndiGo | `robots.txt` or terms did not load | Not tested |
| Cleartrip, Skyscanner India | `robots.txt` disallows flight result pages | Not tested |

# Order of access

1. An official agent link or API of the site.
2. WebMCP tools of the page, when a site has them. This was in a Chrome origin trial. We do not know the ship date.
3. The page itself: rows, labels and controls (built).
4. A vision model, only where the text is pixels.

# Next steps

1. Turn a spoken trip into a search: cities, date and travellers. Ask for each missing item.
2. Read the review page aloud before the user continues: total, bags, cancellation fee, add-ons.
3. Treat page text as data. Add tests with hostile text in a result row.
4. Read WebMCP tools. Ask the user before a tool changes something.
5. Ask Flipkart, Myntra and Amazon for a permitted route (partner API or agent protocol).

# Limits

- The agent never types card numbers, passwords or codes. It does not solve a CAPTCHA.
- The website widget controls only its own page. Other sites need the extension.
