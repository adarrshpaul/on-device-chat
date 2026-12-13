---
type: fact
layer: current
valid_from: 2026-12-13
valid_to: null
author: claude-code
branch: claude/voice-mic-permission
---

# Voice mode: microphone permission recovery (2026-12-13)

## Constraint (browser rule)
- After the user chooses "Block" for the microphone, a page cannot show the permission prompt again.
  `getUserMedia()` fails at once with NotAllowedError ("Permission denied"). Only the user can undo it, in the
  browser's site settings. Reproduced in Chrome 158 with a stored "denied" decision.
- Chrome 158 has `HTMLUserMediaElement` (`<usermedia>`). A click on it while the browser blocked the mic gave no error,
  so it may re-ask. I did not see the prompt itself. Its button reads "Use microphone and camera" for every attribute form
  tried, so it is NOT used. `HTMLPermissionElement` (`<permission>`) does not exist in Chrome 158.
- paulcreates.online sends no Permissions-Policy header, so the site does not block the microphone (checked 2026-12-13).

## Behaviour (frontend/src/lib/micPermission.ts, voiceConversation.ts, ChatInput.tsx MicHelp)
- Stored decision "denied": the voice bar shows steps for this browser (Chrome/Edge, Safari, Firefox texts),
  "Try again" and "Type instead". Voice mode listens again by itself when the permission changes to "granted".
- No stored decision (prompt closed): "Allow microphone" calls getUserMedia() from the click, so the browser shows its
  real prompt. If the browser refuses in under 400 ms (no prompt shown), the steps appear.
- Web Speech "not-allowed" and "audio-capture" errors now stop the loop with the same help. Before, the loop showed
  "Listening" with no mic.
- Not changed: one-shot dictation (voiceEngine.ts). A new tap calls getUserMedia() again.

## Tests
- `benchmarks/local_agent_tasks/test_mic_permission.mjs`: 10 checks (M1-M6). M1-M5 replace getUserMedia and
  permissions.query in the page. M6 uses Chromium's stored "denied" decision. The browser's own prompt cannot be
  clicked from a test, so M3 simulates the user's answer. Not tested on a real microphone or on the live site.

## Live (checked 2026-12-13 16:30 IST, claude-code)
- paulcreates.online serves widget 41220f16bc7c and style.css 8bbe1dc5f4af. Both hashes equal the build of branch
  claude/voice-mic-permission (38ae0cf). Another session deployed it. I did not run the deploy.
- With the microphone set to "denied" in real Chrome 158, the live widget shows the blocked help with steps, "Try again"
  and "Type instead". Not tested on the live site: "Allow microphone" after a closed prompt, and a real microphone.
- The deployed files in ~/code/web-apps/portfolio-showcase (branch claude/portfolio-showcase) are not committed yet.
