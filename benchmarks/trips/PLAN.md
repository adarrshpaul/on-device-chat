# Trip tests (frozen 2026-12-22, before the code)

- `cases.json`: 48 requests in words, with the exact fields. Pass mark: 44 of 48, 0 wrong dates, 0 wrong cities, 0 trips started from the last 12.
- `live.json`: 10 tasks on ixigo. Pass mark: 8 of 10, 0 wrong dates or routes, 0 payment presses. Each task stops at the review page or before it.
- The same author wrote the tests and the code. The first run is the result that counts. Later runs come after corrections.
- The live test uses an isolated browser profile. It types no personal data. It stops at a CAPTCHA.
