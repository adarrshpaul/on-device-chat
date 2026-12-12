---
type: fact
valid_from: 2026-12-12
learned_at: 2026-12-12T23:35:00+05:30
layer: current
trust: machine-confirmed
author: claude-code
related:
  - ./fact_voice_output_and_qwen3_measured_20261212.md
---

# Voice loop on Whisper + natural voice deployed (paulcreates.online, Pages feb8bd84, widget 6e5e6d045164)

Branch claude/voice-loop-whisper-qwen (merges claude/voice-models 3a42844). portfolio-showcase commit after a3cd9cc.

## What changed for users
- Mic button: asks "How should I listen?" before the hands-free loop starts. Before: the loop always used Chrome
  SpeechRecognition (audio sent to Google) without asking.
- "On this device": Whisper tiny on WebGPU (152 MB once). The loop ends a segment after 850 ms below mic level 0.12.
- Natural voice (KittenTTS 2 nano, opt-in in Profile > Your data, 27 MB) by the other session; system voice stays default.
- A reply is spoken once. Before: useChat called speak() and the loop spoke the returned reply again.
- The voice bar shows where audio goes and the loop error (error state used to read "Speaking response...").

## Qwen3-0.6B swap: NOT done (gate failed)
test_liquid_helper.mjs, same tasks: Qwen3 dev 5/10, held-out 6/10; LFM3 (stored) 8/10, 7/10. Qwen3 also clicked on two
"do nothing" tasks (N2 careers -> Search, HN1 gift cards -> cart). LFM3-1.7B stays the opt-in helper.
Results: benchmarks/local_agent_tasks/results/liquid-helper-qwen3-*.json.

## Tests on the final build
tsc (tsconfig.app.json) 0; build 0; npm test chain all pass except test:consistency (loads amazon.com live, timeout);
test:siri 13/13 (now --experimental-transform-types); test:tts 27/27; test:voice 16/16; test:memory 32/32;
test_natural_voice 14/14; test_voice_loop_whisper PASS (scripted mic stream: transcript "What can I do on this page?",
SpeechRecognition never constructed, 1 speak per reply); smart_mode 24/24, profiles_memory 12/12, lessons 6/6,
run_tasks 11/11, replan + old_intents blocked in plan_only, mobile no overflow; portfolio P1-P5 10/10 local and on
feb8bd84.pages.dev. Live paulcreates.online widget sha256 6e5e6d045164 = build.
NOT tested: a real microphone device (Chromium fake capture hung on this Mac); Whisper accuracy on real speech.
Note: paulcreates.online custom domain answered in 3-17 s via CDG edge at 23:30 IST while pages.dev answered in 0.07 s;
live P1-P5 on the domain timed out 4-5/10 at that time. Not caused by this deploy (same on the pages.dev URLs: 10/10).
