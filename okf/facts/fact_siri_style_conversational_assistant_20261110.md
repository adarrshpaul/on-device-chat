---
id: fact_siri_style_conversational_assistant_20261110
title: 100% On-Device Siri-Style Conversational Assistant Architecture
created_at: 2026-11-10T18:15:00+05:30
layer: current
status: implemented
tags: [voice, coreference, spatial-vision, session-store, on-device-chat, siri]
---

# Fact: 100% On-Device Siri-Style Conversational Assistant Architecture

## 1. Context & Motivation
Advancing `on-device-chat` into an autonomous, Siri-style conversational web operator required solving four critical friction points identified in previous audits:
1. **Dialogue Amnesia & Isolated Intent Parsing**: Previously, `escalationManager.ts` and decision routers treated queries in isolation. Pronouns ("it", "that", "another one", "remove it", "what is its price?") failed because antecedent entity context was lost across turns.
2. **Disconnected Visual/Spatial Grounding**: Users asking "what's on my screen right now?" or "click the top button" received raw technical selectors or ungrounded responses.
3. **Manual Push-to-Talk Voice Latency**: Voice input was restricted to push-to-talk, filling the text box without automatic sending or spoken audio response.
4. **Basic Thread Storage**: Chat sessions lacked pinning, instant search filtering, and inline renaming.

## 2. Implemented Architecture & Primitives

### A. Coreference Resolution Engine (`frontend/src/lib/coreferenceResolver.ts`)
- **Anaphora Detection**: Identifies pronouns (`it`, `this`, `that`, `them`), continuations (`another one`, `one more`, `again`), relative inquiries (`what is its price?`, `how much does it cost?`), and actions (`remove it`, `delete that`).
- **Antecedent Recovery**: Scans reverse dialogue history (prior 6 turns) and `workingMemory.lastTargetName` to identify previously confirmed entity actions.
- **Contextual Query Rewriting**: Resolves e.g. `"add another one"` $\to$ `"add Ultra ANC Headphones to cart"` and `"remove it"` $\to$ `"remove Ultra ANC Headphones from cart"`.
- **Architectural Honesty (Rule §7)**: Leaves queries untouched when no antecedent exists; zero invented entities.

### B. On-Screen Spatial Perception (`frontend/src/lib/onScreenPerception.ts`)
- **Viewport Bounding Detection**: Filters DOM candidate elements to what is physically visible within `window.innerWidth` and `window.innerHeight`.
- **Natural Scene Synthesizer**: Generates concise, human-sounding summaries highlighting visible headlines, primary actions, and interactive count without raw selectors.
- **Spatial Reference Resolver**: Maps relative positions ("first", "second", "third", "top", "bottom", "last") to ordered clickable candidates and builds verified selectors.

### C. Hands-Free Siri Voice Conversation Loop (`frontend/src/lib/voiceConversation.ts`)
- **Silence Auto-Send (~850ms)**: Continuously buffers speech recognition; when silence exceeds 850ms, automatically submits query to the agent harness.
- **On-Device Speech Synthesis (TTS)**: Utters responses aloud using `window.speechSynthesis`. Explicitly prefers and labels on-device local voices (`voice.localService === true`).
- **Spoken Text Sanitizer**: Strips markdown, code fences, URLs, and bullet markers for human-like auditory output.
- **Web Audio Barge-In Interruption**: Continuously monitors microphone energy via `AudioContext` + `AnalyserNode`. If the user begins speaking while the agent is talking (energy $>0.18$), TTS cancels immediately and switches to `listening`.
- **Siri HUD Progression**: Reactive visual states in `ChatInput.tsx` (`Listening...` $\to$ `Thinking...` $\to$ `Speaking...` $\to$ `Listening...`) with 1-tap `✕` exit.

### D. HuggingChat-Style Session Threads (`frontend/src/lib/sessionStore.ts` & `ChatWidget.tsx`)
- **Thread Pinning (`togglePinSession`)**: Sets `pinned: true/false`; pinned sessions sort to the top of the history list with an amber `Pin` badge.
- **Inline Renaming (`renameSession`)**: Inline pencil edit button with immediate Save/Cancel keyboard controls (`Enter`/`Escape`).
- **Instant Search Filter (`searchSessions`)**: Real-time keyword filter across both session titles and message contents.

## 3. Empirical Verification
- **Unit Suite (`tests/test_siri_conversational_assistant.mjs`)**: 13/13 passing tests covering coreference resolution, spatial perception, voice sanitization/state machine, and IndexedDB session pinning/renaming/search.
- **Full Suite Regression (`npm test`)**: All 20 test suites passing (Giskard, Safety Gate, Task 117, Task 114, Todo Manager, Voice Input, Grounding, Vega Engine, Universal Harness, SOTA Benchmarks, Workflows, Specialty Matrix, Extension Sync, Consistency, Industrial OT, UISpec, Evals, Audit Fixes, Vega Guide, and Siri Conversational Assistant).
- **TypeScript & Build**: `tsc --noEmit`, production `npm run build`, and `npm run build:docs` compile cleanly.
- **Live Deployment**: Deployed `frontend/docs` to Cloudflare Pages project `local-agent-harness` via `npx wrangler pages deploy`. Live endpoint `https://agent.paulcreates.online` verified with HTTP/2 200 OK.
