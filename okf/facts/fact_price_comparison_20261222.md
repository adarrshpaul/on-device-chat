---
type: Fact
title: Price comparison across shops through Shopify's catalogue
author: claude-code
layer: current
valid_from: 2026-12-22
status: committed locally, not pushed, not deployed
---

# Price comparison

## What was built

- `lib/shop/shopAsk.ts` reads the product, country, budget, size, colour and condition. It asks for a missing product or country.
- `lib/shop/catalog.ts` calls the Shopify Global Catalog. The extension background sends the call to one fixed address.
- `lib/shop/shopOffers.ts` decides which offers are the asked product and which prices look wrong.
- `lib/shop/shopRun.ts` asks one time for permission, then replies with links. It opens a product page. It never opens checkout.

## Results

| Test | Result |
|---|---|
| Frozen requests, first run | 37 of 38 |
| Frozen requests, after one fix | 38 of 38 |
| Frozen offer lists | 7 of 7 |
| Live searches, first run | 1 of 8, a false pass (the page cannot call the catalogue) |
| Live searches, second run | 8 of 8 |
| Live searches, third run | 6 of 8 (a fake price, and status 429) |
| Live searches, fourth run after fixes | 8 of 8 |

## Constraints found

- A web page cannot call the catalogue. The cross-origin check returns status 400. The website widget says that it needs the extension.
- The catalogue gives 10 products for each page and reported a total of 20. A limit of 40 did not change that.
- Too many searches at once give status 429. The code waits 2 seconds and tries one more time.
- Fake offers exist. A search for Sony WH-1000XM5 in India returned prices from INR 500 to INR 1,799. Real offers start near INR 19,000.
- The guard compares prices. It cannot prove that a shop is honest. If all offers are fake, the guard does not see it.
- The code uses the example agent profile that Shopify hosts. Host our own profile before a public release.

## Limits

- Offers in another currency are left out. There is no currency conversion.
- Style ideas ("outfit for a beach wedding") use the same search. No live test covers them.
- Amazon, Flipkart and Myntra offers were not seen in the results.
