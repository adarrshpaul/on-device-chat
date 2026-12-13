---
type: fact
layer: current
valid_from: 2026-12-13
valid_to: null
author: claude-code
trust: machine-confirmed (one Mac, one network, 2026-12-13 17:30-18:00 IST)
---

# paulcreates.online is slow from this network: Paris (CDG) serves it

## Measured (this Mac, location IN)
- `/cdn-cgi/trace`: paulcreates.online gives colo=CDG. cloudfare-portfolio-app-41v.pages.dev gives colo=BLR. IPv4 and IPv6
  gave the same result. Both hostnames serve the same Pages project and the same bytes.
- Widget bundle (272 KB gzip), 10 requests per hostname, `curl --compressed`: custom domain 2.3-5.0 s (average 3.3 s),
  pages.dev 0.11-0.30 s (average 0.14 s). Every custom-domain request came from CDG. Every pages.dev request came from BLR.
- Page HTML, 3 requests: custom domain 1.1-3.8 s, pages.dev 0.07-0.38 s.
- The other session saw the same on 2026-12-12 23:30 IST (3-17 s on the domain, 0.07 s on pages.dev).
- Real Chrome 158, cold profile, 3 runs per hostname, average: page load event 2.7 s (custom) and 0.6 s (pages.dev).
  The widget API (`EdgeOperator.open`) appears after 9.0 s (custom) and 5.8 s (pages.dev).
  Panel opens in 0.12 s and 0.07 s. Long tasks 28 ms and 21 ms.

## What is the app and what is the network
- Network: the custom domain adds about 3 s of delay per asset set. Cause NOT known (zone plan, routing setting or
  ISP peering are all possible). Zone and DNS settings belong to the user. Not changed.
- App, by design: `src/index.html` starts the widget 5 s after the page load (requestIdleCallback plus 5 s timeout), or at
  the first click, key or touch. That explains the 5.8 s on pages.dev.
- Not a regression from the mic work: the widget grew from 264 KB to 272 KB gzip (+3%) over 5 commits.
  style.css is 673 KB raw and 27 KB gzip.

## Open
- Not measured: another network (phone hotspot). If the custom domain reaches BLR or BOM there, the cause is the ISP route.
- Not measured: Lighthouse, and the Whisper or natural voice model downloads.
