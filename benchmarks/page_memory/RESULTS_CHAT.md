# The page reader in the chat (2026-12-22)

Real widget in Chrome, `node chat.mjs`. "Right" counts direct answers only, by a word check. "I couldn't find that" is never counted as right here.
Set 1 was used to tune. Set 2 was unseen until its first run. After that run the code changed again, so the "final" row of set 2 is not an unseen result.

| Run | Right, of 24 | Wrong line or fact | Says something when the page has no answer, of 12 |
|---|---|---|---|
| Set 1, rules only | 1 | 3 | 4 |
| Set 1, reader on, final | 18 | 2 | 0 |
| Set 2, rules only | 10 | 6 | 3 |
| **Set 2, reader on, first run (unseen)** | **12** | **4** | **1** |
| Set 2, reader on, final | 15 | 3 | 1 |

Older 52 questions (rules were tuned on them): 35 of 42 and 10 of 10, with and without the reader. After that run one more change keeps the rule answer for yes or no questions.
That change was not run on the 52 questions again.

## Pass marks (PLAN_CHAT.md), on the unseen run

1. More right answers than rules only: met (12 and 10).
2. A stated fact on at most 1 of 12 questions without an answer: met (1, from the rules).
3. At most 2 wrong facts from the model: **not met** (3).
4. Changed: the model may overrule a weak rule answer. It lost 4 right rule answers in this run. Rows of a table are now kept.
5. Median time to the model answer at most 1 s: met (0.34 s). The page read before it is not in this time.
6. Voice with all models: met. One run each, one synthetic voice: median delay 0.98 s with the reader and 0.97 s without. No page errors.

GPU process of Chrome with Whisper, Silero and Kokoro: 1.8 GB. With the reader too: 2.4 to 2.5 GB. The Mac has 16 GB and was using swap.

## Limits

- The check shows that the words come from one place on the page. It does not show that the answer is right. Example: "after two years, only security fixes" became "security fixes last for two years".
- Only the first 24,000 characters are read. Text in `aside`, menus, frames and canvas is not read.
- One change on the page causes a full new read. A page that changes all the time makes each question wait for a read (up to about 6 s on a long page).
- Voice mode waited for the first download (27.9 s in a repeat). Fixed on 2026-12-22: 4.8, 4.2 and 5.2 s in three first downloads. The voice models were already cached.
- Not tested: real people, a real microphone, phones, other computers, the extension on other sites.
