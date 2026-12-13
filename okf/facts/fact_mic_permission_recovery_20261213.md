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

## Second round and deploy (2026-12-13 17:00 IST, claude-code, user approved)
- Cause of "nothing happened": with the mic blocked, "Try again" gave the same panel again, so a press looked dead.
  Fix: after a refused retry the panel says "Still blocked". Chrome and Edge also show the site settings address
  (chrome://settings/content/siteDetails?site=<origin>) with a Copy button. Checked in Chrome 158: it opens the site's
  settings page with the Microphone dropdown.
- Deployed widget 07568e017561 (style.css cfc0da1b2793) as Pages d33a1a7f. Commit 115dff2 on claude/voice-mic-permission.
  Commit b55064d in ~/code/web-apps/portfolio-showcase (claude/portfolio-showcase) holds the deployed files.
- Live check in real Chrome 158 with the mic set to "denied": the panel shows. The "Still blocked" line shows after
  Try again. The settings address shows. Not tested live: a real microphone, and "Allow microphone" after a closed prompt.
- Tests: test_mic_permission 12/12, test:voice 16, test:siri 13, test:memory 32, test:tts 27, smart_mode 24,
  profiles_memory 12, lessons 6, run_tasks and mobile exit 0.

## Third round (2026-12-13 17:30 IST, claude-code, user approved)
- The user's screenshot still showed the OLD text "The microphone did not start (Permission denied)." The live bundle no
  longer contains that text, and index.html is no-cache. So the user's tab or browser ran an old copy. Reload the page.
- One button in every mic help state: "Ask for microphone permission". It calls getUserMedia() from the click.
  If you blocked the site, the browser refuses at once and the panel says "Still blocked".
- Deployed widget d702f55cee06 as Pages 9909b77a. Commit b08bddb on claude/voice-mic-permission. Commit in
  portfolio-showcase: see git log (claude/portfolio-showcase).
- Not observed: Chrome's real permission prompt after the user resets the site to "Ask". Automation cannot show it.
