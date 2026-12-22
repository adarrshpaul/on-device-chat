# Qwen3.5-0.8B and LFM3-1.7B on the same frozen sets (2026-12-22)

`node text_models.mjs <model id> <out.json>`. Both q4f16 on WebGPU, Chrome, one run each, greedy, thinking off, same prompts.

| | Qwen3.5-0.8B (text only) | LFM3-1.7B |
|---|---|---|
| Download | about 490 MB | about 1,090 MB |
| Page questions, exact-word check | 34 of 42 | 29 of 42 |
| Page questions, read by hand | 38 of 42 | 30 of 42 |
| Questions with no answer on the page | 8 of 10 by the check, 9 by hand | 10 of 10 |
| Wrong facts stated | 5 (an exact day it made up, a passport price given for car insurance, SQLite traffic, a code name, a muddled driving rule) | 0 |
| Time to the first word | 1.0 s | 1.9 s |
| Choosing a button, 28 goals | 12 right, 16 wrong buttons | 16 right, 1 wrong button |

- LFM3 fails by saying "Not found on page". Qwen fails by stating something wrong.
- Hand reading was mine and not blind. The button prompt was written for LFM3, so it can favour LFM3.
- The page questions were seen when the rules were written. The models did not see them before.
- The vision part of Qwen3.5 was not tested.
