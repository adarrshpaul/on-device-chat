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

# Build plan: one task harness for trips and shopping (2026-12-22, proposed)

One loop for both: understand, ask, search, read, compare, open, check, hand over. Trips and shopping differ only in the fields that they need.

1. Task record: the goal, the fields, the results and the current step. It stays across page loads and a browser restart.
2. Trip search: read cities, date and travellers from one sentence. Ask for each missing item. Open the search by an official site link, or fill in the search form.
3. Shopping: search, filter, compare, select size or colour, add to cart, read the cart total. Test first on practice shops and on store.paulcreates.online.
4. Check before hand-over: compare the item, date and price on the last page with the request. Report each difference.
5. Site rules: a list of permitted, not permitted and unknown sites, with the source and the date. The agent stops on a site that is not permitted.
6. Safety tests: hostile text in a result, a changed price, an add-on that is already selected, a CAPTCHA.
7. Voice: run the same tasks by speech.

Pass marks before a release: 0 wrong purchases or wrong dates, 0 payment presses, 8 of 10 unseen tasks complete.

## Update 2026-12-22: steps 1 to 3 are built, and the goal is wider

The user wants all trip sites (India, US, UK), destination search, lifestyle search and price comparison, all local.
Results of steps 1 to 3 are in `fact_trip_search_steps_1_to_3_20261222.md`.

- **Price comparison (next):** the Shopify Global Catalog MCP (`https://catalog.shopify.com/api/ucp/mcp`) answered `tools/list` without a key.
  It groups the same product from many shops. The search words go to Shopify, so this part is not fully local. Tell the user.
- **Lifestyle search:** the same catalogue, with style, size and budget as limits. Not tested.
- **Destinations:** Wikivoyage robots.txt allows `/wiki/` pages. The agent can read them and quote the source. Not built.
- **More flight sites:** the user opens the site and asks there. Sites that refuse agents stay closed.
- **WebMCP:** use the site's own tools when a page offers them. No production travel site is confirmed.
- **Techniques to adopt** (from papers, not measured here): a site map per site, a checklist for each task,
  small page views, and a check of the page after each action.

## Update 2026-12-22 (later): price comparison is built. Future work from the user

Price comparison: see `fact_price_comparison_20261222.md`.
The user asked for these as future work, after price comparison. None is built, and no site rules are checked yet:

- Hotels.
- Villas, homestays and Airbnb.
- Holiday packages.
- Trains, buses and cabs.
- Tourist destinations (Wikivoyage) and style search, from the earlier list.

For each one, read the rules of the site first. Use an official link or API where one exists. The user signs in and pays.
