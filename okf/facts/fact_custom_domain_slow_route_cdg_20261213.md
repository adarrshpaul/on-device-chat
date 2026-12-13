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

## Start-sooner change (2026-12-13 18:30 IST, claude-code, user chose it)
- Change: `src/index.html` in portfolio-showcase starts the widget when the page is idle after load, at most 1.5 s later.
  Before it waited for idle plus 5 s. Commit 0675a26 (claude/portfolio-showcase). NOT deployed. The user decides.
- Measured on localhost, Chrome 158, 4x CPU slowdown, 4 cold runs each: widget API ready 5.4 s (old) against 0.46 s (new).
  Main-thread blocking (sum of long tasks above 50 ms) 0 ms (old) against 5 ms (new). The longest task was 51 ms (old)
  and 71 ms (new). LCP 183 ms and 224 ms. Layout shift 0 for both. Run 4 of the new build was slower in load (608 ms).
- Not measured: a Lighthouse score. An earlier commit added the 5 s delay to protect it. Lighthouse is not installed on this Mac.
- Not changed: the network route. On the custom domain the 272 KB widget still needs about 3 s to download.

## Deployed (2026-12-13 18:50 IST, claude-code, user approved)
- Deployed commit 0675a26 as Pages b170c56c. The live HTML on both hostnames contains the new timing (idle, at most 1.5 s).
- Live check, real Chrome 158, cold profile, 3 runs each, no CPU slowdown. Widget API ready after navigation:
  pages.dev 0.6 s on average (0.27-1.25 s). It was 5.8 s before. Custom domain 9.1 s on average (7.9-11.5 s). It was 9.0 s before.
- So the change helps where the route is fast. On the custom domain it did not help in this sample. The page load itself
  took 2.5-10.3 s there (average 5.9 s, earlier sample 2.7 s), so route noise is larger than the gain. 3 runs is a small sample.
- The earlier projection "about 3.5 s sooner on the custom domain" was wrong for this sample. Time from load event to
  widget ready on the custom domain fell from 6.3 s to 3.2 s, but the load event itself came later.
- Next step is the route (Cloudflare dashboard checks, phone-hotspot test). Not done by claude-code.
