# Price comparison test plan (fixed before the code, 2026-12-22)

- `cases.json` holds 38 requests and 7 offer lists. Pass: 35 of 38 requests, 0 false starts (N cases), 0 wrong countries.
- Offer lists: 7 of 7. The cheapest offer must be the asked product, new, in the buyer's currency and not suspicious.
- `live.json` holds 8 real searches. Pass: 7 of 8, 0 suspicious prices named as cheapest.
- The first run is the result that counts. Fix, then report both numbers.
- The offer lists are invented. O1 and O2 follow a pattern that the first catalogue searches showed.
