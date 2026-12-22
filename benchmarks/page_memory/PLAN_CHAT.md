# Pass marks for page memory in the chat (written 2026-12-22, before the code)

Set: `cases_chat.json`, 24 questions with an answer and 12 without. The pages were used before. The questions are new.
Arm A is the committed widget (rules only). Arm B is the widget with Qwen on.

1. B gives more right answers than A.
2. Of the 12 questions without an answer, B states a fact in at most 1.
3. B shows at most 2 wrong facts from the model in all 36.
4. The answers that the rules give do not change.
5. After the page is read, the median time from Enter to the model answer is at most 1 s.
6. With voice on (Whisper, Silero, Kokoro and Qwen loaded), voice turns still work and no page error occurs.

## Second set (frozen before any change after the first run)

The first run gave 8 of 24 (rules only: 3 of 24). I saw the answers, so changes after it are tuned on that set. `cases_chat2.json` has 24 new questions
with an answer and 12 without. It runs once, after the last change. The same marks apply, but mark 4 changes: the first run showed rules that
answer with the wrong line. The model may now overrule a rule answer with a score below 0.8.
