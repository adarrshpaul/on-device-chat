---
type: fact
layer: current
author: claude-code
valid_from: 2026-12-22
trust: measured with benchmarks/page_answers and benchmarks/voice/loop. Synthetic speech. Rules only.
---

# The chat answers questions with text from the page (2026-12-22)

- `frontend/src/lib/pageAnswer.ts` selects one sentence, table cell or row. `pageAnswerDom.ts` reads the live page. No model is used.
- `useChat.ts` does not send a page question to the rule planner. `escalationManager.ts` step 2.58 answers it before navigation.
- With Gemini Nano or Gemma active, step 2.58 does not answer. The model does. This path has no test.
- `spokenReply` in `spokenAnswer.ts` removes selectors, marks and the source line before speech.
- Unseen real pages: 16 of 22 correct on the first run. The final build has 4 wrong answers and 3 missed answers in 42 real-page questions.
- Voice test: 15 of 18 useful replies. It was 5 of 18. The delay is the same (1222 ms).
- The widget build is 1f666590b465. It is not deployed.
- Next: match misheard words to the closest button, and ask if not sure.
- Details: `benchmarks/page_answers/RESULTS.md`.
