# Pre-registration: does rank fusion help page recall? (written 2026-12-13 BEFORE the first run)

Question: does reciprocal rank fusion (RRF, k = 60 fixed) of three rankings put the right page at rank 1 more often
than the best single ranking?
Rankings: (a) graph word match (`GraphCore.findPages`, full list), (b) BM25 over the page text (title, h1, labels;
k1 = 1.5, b = 0.75, lowercase alphanumeric words, no stemming), (c) MiniLM cosine (Xenova/all-MiniLM-L6-v2, the widget's model).
Data: `pages_queries.json` (dev, 40 answerable queries) and `pages_queries_holdout.json` (30 answerable), unchanged.
Metric: top-1 correct and right-page-in-top-3, on answerable queries only. Ranking only.
No-answer queries are out of scope: RRF scores have no calibrated cutoff, so "when to stay silent" is a separate question.
No tuning: k, k1 and b are fixed above. No other fusion weights.
Success ("fusion helps"): fusion top-1 >= best single top-1 + 3 on dev AND on held-out. Otherwise report "no clear gain".
Sanity check: MiniLM alone must give about 29/40 top-1 on dev (the earlier Gate A note). If not, stop and find out why.
Caveat: the held-out set was used before (Gate A2, for a different rule). Nothing is tuned here, so leakage is small.
Corpus caveat: each site has few pages, so BM25 statistics are crude.
