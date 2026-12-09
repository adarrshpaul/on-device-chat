# Gate A (written 2026-12-10 before the first run)
Answerable queries: 40. No-answer queries: 10.
Pass when BOTH hold:
1. fused (graph if score >= 0.75, else MiniLM cos >= 0.5) picks the right page at least 8 more times than graph alone (20% of 40).
2. fused gives a wrong page (wrong page on an answerable query, or any page on a no-answer query) at most 5 times (10% of 50).

## Result on the dev set (pages_queries.json): Gate A FAILED as written
- Cutoff cos >= 0.5 (fixed before the run): fused 7/40 right vs graph 3/40 (+4, needed +8), 0 wrong pages.
- MiniLM ranked the right page first about 29/40 times, but its cosine values were low (0.1-0.5).

## Rule chosen on the dev set only (2026-12-10): cos >= 0.30 AND top1 - top2 >= 0.10
- Dev: 20/40 right, 1 wrong page (graph alone 3/40).

## Gate A2 on the held-out set (pages_queries_holdout.json, 30 answerable, 8 no-answer), written BEFORE applying:
1. fused right >= graph right + 6 (20% of 30).
2. wrong pages <= 4 (10% of 38).
GATE A2 PASS: gain 12 >= 6, wrong 3 <= 4
