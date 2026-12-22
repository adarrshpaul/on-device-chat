---
type: fact
title: The agent can read a results list and open the chosen result, tested on ixigo
layer: current
valid_from: 2026-12-22
author: claude-code
---

# What was built

- `frontend/src/lib/webTask/offerAsk.ts`: reads the request (rank, price limit, stops, time, rating, place, name). No page access.
- `frontend/src/lib/webTask/offers.ts`: finds rows that repeat and show a price. No site-specific selector. It scrolls the list to load more rows.
- Each reply gives the number of rows that it read.
- "Book" or "open" names one result and asks first. Only a clear yes presses the button. The safety gate still runs.
- If the row or its price changed while the question waited, the agent does not press.
- The user signs in, enters traveller data and pays. The agent does not.

# Bugs found and corrected

- `priceOf` read "$1033.99" as 103. This also affected the older cart rules.
- A filter request for "non-stop" also set "1 Stop" and "2+ Stops".
- The answer to "What is the total amount?" was the label without the amount.

# Live test on ixigo (sample routes, isolated browser profile)

- DEL to BOM, 15 January 2027: 174 rows read in about 7 seconds. The first build read 3 rows.
- The Air India price and the after-6-pm price were the same as the prices in the ixigo sidebar.
- BLR to GOI, 20 January 2027: 116 rows read in about 5 seconds.
- Both routes reached the page "Review Flight Details". The test stopped there. No sign-in, no personal data, no payment.
- Two practice shops also worked: books.toscrape.com and webscraper.io.
- Not tested: a real booking, voice on ixigo, return trips, the date fields of the search form.
- The routes were opened by link. The agent does not yet turn "Delhi to Mumbai on 15 January" into a search.
