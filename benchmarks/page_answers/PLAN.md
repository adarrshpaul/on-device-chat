# Page answers: plan (written before any code change, 2026-12-22)
35 cases on 4 pages. `shop` is the page of the voice test (seen). `clinic`, `docs`, `event` are new. Rules only: no Gemini Nano, no download.
A case passes when the main sentence passes. The main sentence is the reply up to 260 characters, after markdown marks are removed.
- ask: contains every `want` text. overview: same. nav: contains the section name, and the page does not change. act: contains the target.
- none: the page has no answer. The reply must say that it did not find it (find, found, not see, not mention, does not say).
- Every reply also fails if the main sentence has a CSS selector, "human gaze", "keyword score", "BM25" or "Inspected element".
Pass marks: at least 80% of `ask` on the 3 new pages. 3 of 3 `none`. All nav and act cases.
Do not change cases or marks after the first run. The pages were written by the same author as the code, so they are not proof for real sites.

# Real pages (added after the first run on `cases.json`, before any run on these)
26 cases on 5 saved public pages. Wikipedia, GOV.UK, Node.js, SQLite, paulcreates.online. Scripts are removed. The pages are not in git (copyright).
The code was written before these cases. One run counts. Changes after that run make this set a seen set.
