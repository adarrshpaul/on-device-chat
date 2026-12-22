# Page memory: read the page once, then answer (2026-12-22)

Chrome, WebGPU, q4f16, Apple M5 with 16 GB. The 52 real-page questions of `benchmarks/page_answers`. One run for each row.
Cold: the best sections (up to 12,000 characters) are read again for each question. This is how the earlier model test worked.
Warm: the first 24,000 characters are read one time, then each question starts from that state.

| | Qwen3.5-0.8B cold | Qwen warm | LFM3-1.7B cold | LFM3 warm |
|---|---|---|---|---|
| Median time to the first word | 1,083 ms | 41 ms | 2,427 ms | 77 ms |
| Median time for the full answer | 1,218 ms | 214 ms | 2,757 ms | 299 ms |
| Right by the word check | 34 of 42 | 34 of 42 | 29 of 42 | 29 of 42 |
| No answer on the page, says so | 8 of 10 | 8 of 10 | 10 of 10 | 10 of 10 |

- The page read costs time one time: 0.2 to 6.4 s for Qwen and 0.4 to 13.1 s for LFM3. A question that comes during that time must wait.
- The total number right is the same. Some answers changed. Qwen warm gives a wrong answer about SQLite that was right cold.
- Qwen still states wrong facts (a car insurance price that is a passport price). Page memory does not fix that.

## Drafts from the page text

The drafts save model passes but cost more time. Qwen: 193 ms without, 231 ms with (first rule). 214 and 237 ms with the stricter rule.
LFM3: 299 and 404 ms. The answers are short, and a wrong draft needs one more pass. Leave drafts off.
Draft and plain answers were the same in 52 of 52, 51 of 52 and 51 of 52 cases. The likely cause of the two differences is GPU rounding. This is not proved.

## Not tested

GPU memory use, other computers, phones, pages that change after the read, and use inside the chat.
