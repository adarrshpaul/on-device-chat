---
type: fact
layer: current
author: claude-code
valid_from: 2026-12-22
trust: measured with benchmarks/misheard. Synthetic voices, pages by the author.
---

# The agent repairs misheard words with the labels on the page (2026-12-22)

- `frontend/src/lib/closestLabel.ts` compares the sound of the words with the visible controls and headings.
- The same sound: the agent acts. A close sound: the agent asks "Did you mean X?". Yes, or the name, runs it through the safety gate.
- `planner.ts` asks before "I can't find". `useChat.ts` reads the reply, and asks when no rule understood a sentence.
- Held-out set, whole widget: 81 of 103 right (13 of 103 before). No wrong button. 28 of 28 absent targets caused no question.
- One case counts as a wrong scroll. The reply went to the right section ("Go to new arrival").
- All 25 suites pass. Lint has the same 28 errors as before. Commit 7659d0c. Not pushed. Not deployed.
