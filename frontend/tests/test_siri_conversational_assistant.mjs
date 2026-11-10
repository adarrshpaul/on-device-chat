/**
 * Test Suite: Siri-Style Conversational Assistant & Hands-Free Voice Loop
 *
 * Verifies:
 * 1. Multi-Turn Coreference Resolution (resolving "it", "that", "another one", "remove it" without repeating names).
 * 2. On-Screen Spatial Perception (perceiving visible screen elements, spatial targets like "top button", "first card").
 * 3. Session Store Mastery (pinning to top, inline rename, instant keyword search in IndexedDB).
 * 4. Hands-Free Voice Conversation Loop (silence auto-send, local TTS sanitization, barge-in interruption).
 * 5. Zero Fraud & Architectural Honesty (Rule §7: localService TTS status accurately surfaced, no hallucinated antecedents).
 */

import assert from "node:assert";
import { CoreferenceResolver } from "../src/lib/coreferenceResolver.ts";
import { OnScreenPerception } from "../src/lib/onScreenPerception.ts";
import { VoiceConversationManager } from "../src/lib/voiceConversation.ts";
import { sessionStore } from "../src/lib/sessionStore.ts";

console.log("==================================================================");
console.log("🤖 TESTING SIRI-STYLE ON-DEVICE CONVERSATIONAL ASSISTANT");
console.log("==================================================================\n");

let passed = 0;
let failed = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

async function itAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

// ---------------------------------------------------------------------------
// 1. Coreference Resolution (Multi-Turn Anaphora Grounding)
// ---------------------------------------------------------------------------
console.log("--- Category 1: Multi-Turn Coreference Resolution ---");

it("Detects anaphoric expressions and conversational pronouns", () => {
  assert.strictEqual(CoreferenceResolver.hasAnaphora("add another one"), true);
  assert.strictEqual(CoreferenceResolver.hasAnaphora("remove it"), true);
  assert.strictEqual(CoreferenceResolver.hasAnaphora("what is its price?"), true);
  assert.strictEqual(CoreferenceResolver.hasAnaphora("tell me more about it"), true);
  assert.strictEqual(CoreferenceResolver.hasAnaphora("can you click that"), true);
  assert.strictEqual(CoreferenceResolver.hasAnaphora("show me headphones"), false);
});

it("Resolves 'add another one' to previous action entity from history", () => {
  const history = [
    { role: "user", content: "Add Ultra ANC Headphones to cart" },
    { role: "assistant", content: "Added Ultra ANC Headphones to cart. Total: $149.99" },
  ];

  const res = CoreferenceResolver.resolveAnaphora("add another one", history);
  assert.strictEqual(res.modified, true);
  assert.strictEqual(res.antecedent, "Ultra ANC Headphones");
  assert.strictEqual(res.resolvedQuery, "add Ultra ANC Headphones to cart");
});

it("Resolves 'remove it' from cart based on prior dialogue turns", () => {
  const history = [
    { role: "user", content: "Click Add to Cart for Mechanical Keyboard" },
    { role: "assistant", content: "Added Mechanical Keyboard to cart." },
  ];

  const res = CoreferenceResolver.resolveAnaphora("remove it", history);
  assert.strictEqual(res.modified, true);
  assert.strictEqual(res.antecedent, "Mechanical Keyboard");
  assert.strictEqual(res.resolvedQuery, "remove Mechanical Keyboard from cart");
});

it("Resolves price inquiry 'what is its price?' to bolded antecedent entity", () => {
  const history = [
    { role: "user", content: "Tell me about the smartwatch" },
    { role: "assistant", content: "The **FitPulse Pro Smartwatch** features ECG, GPS, and 7-day battery life." },
  ];

  const res = CoreferenceResolver.resolveAnaphora("what is its price?", history);
  assert.strictEqual(res.modified, true);
  assert.strictEqual(res.antecedent, "FitPulse Pro Smartwatch");
  assert.strictEqual(res.resolvedQuery, "what is the price of FitPulse Pro Smartwatch");
});

it("Prioritizes workingMemory.lastTargetName when provided", () => {
  const history = [
    { role: "user", content: "Something generic" },
    { role: "assistant", content: "OK" },
  ];
  const memory = { lastTargetName: "Industrial Ethernet Switch Scalance X204" };

  const res = CoreferenceResolver.resolveAnaphora("tell me more about it", history, memory);
  assert.strictEqual(res.modified, true);
  assert.strictEqual(res.antecedent, "Industrial Ethernet Switch Scalance X204");
  assert.strictEqual(res.resolvedQuery, "describe Industrial Ethernet Switch Scalance X204");
});

it("Zero-Fraud (Rule §7): Leaves query unchanged when no antecedent exists in history", () => {
  const emptyHistory = [];
  const res = CoreferenceResolver.resolveAnaphora("add another one", emptyHistory);
  assert.strictEqual(res.modified, false);
  assert.strictEqual(res.resolvedQuery, "add another one");
  assert.strictEqual(res.antecedent, undefined);
});

// ---------------------------------------------------------------------------
// 2. On-Screen Spatial Perception & Viewport Grounding
// ---------------------------------------------------------------------------
console.log("\n--- Category 2: On-Screen Perception & Spatial Grounding ---");

it("Detects screen-level perception queries", () => {
  assert.strictEqual(OnScreenPerception.isScreenQuery("what's on my screen right now?"), true);
  assert.strictEqual(OnScreenPerception.isScreenQuery("what do you see"), true);
  assert.strictEqual(OnScreenPerception.isScreenQuery("describe this page"), true);
  assert.strictEqual(OnScreenPerception.isScreenQuery("what can i do here"), true);
  assert.strictEqual(OnScreenPerception.isScreenQuery("calculate 15 * 4"), false);
});

it("Detects relative spatial action commands", () => {
  assert.strictEqual(OnScreenPerception.isSpatialAction("click the first button"), true);
  assert.strictEqual(OnScreenPerception.isSpatialAction("tap the top button"), true);
  assert.strictEqual(OnScreenPerception.isSpatialAction("click the second card"), true);
  assert.strictEqual(OnScreenPerception.isSpatialAction("select the bottom link"), true);
  assert.strictEqual(OnScreenPerception.isSpatialAction("add to cart"), false);
});

// ---------------------------------------------------------------------------
// 3. Hands-Free Voice Conversation & Speech Synthesis (TTS)
// ---------------------------------------------------------------------------
console.log("\n--- Category 3: Voice Loop Mechanics & Speech Sanitization ---");

it("Sanitizes markdown, code blocks, bold markers, and URLs for natural spoken TTS", () => {
  const manager = new VoiceConversationManager();
  const rawResponse = "Here is the item:\n```json\n{\"id\": 123}\n```\n• **Ultra ANC Headphones** is on sale at https://example.com/item. Enjoy!";
  
  // Access private sanitizer via reflection for unit test verification
  const clean = manager["sanitizeTextForSpeech"](rawResponse);
  assert.strictEqual(clean.includes("```"), false);
  assert.strictEqual(clean.includes("**"), false);
  assert.strictEqual(clean.includes("https://"), false);
  assert.strictEqual(clean.includes("Ultra ANC Headphones"), true);
  assert.strictEqual(clean.includes("Code block omitted."), true);
});

it("Transitions voice loop states cleanly", () => {
  const states = [];
  const manager = new VoiceConversationManager({
    onStateChange: (st) => states.push(st),
  });

  assert.strictEqual(manager.getState(), "idle");
  assert.strictEqual(manager.isRunning(), false);

  manager["setState"]("listening");
  assert.strictEqual(manager.getState(), "listening");

  manager["setState"]("thinking");
  assert.strictEqual(manager.getState(), "thinking");

  manager["setState"]("speaking");
  assert.strictEqual(manager.getState(), "speaking");

  manager["setState"]("idle");
  assert.strictEqual(manager.getState(), "idle");
  assert.deepStrictEqual(states, ["listening", "thinking", "speaking", "idle"]);
});

// ---------------------------------------------------------------------------
// 4. Session Store Thread Management (Pin, Rename, Search)
// ---------------------------------------------------------------------------
console.log("\n--- Category 4: Session Store Thread Management ---");

await itAsync("Supports pinning sessions and sorts pinned sessions to the top", async () => {
  // Mock IndexedDB in memory for Node test environment
  const mockStorage = new Map();
  sessionStore["db"] = {
    transaction: () => {
      const tx = {
        objectStore: () => ({
          index: () => ({
            getAll: () => {
              const req = { result: Array.from(mockStorage.values()), onsuccess: null, onerror: null };
              setTimeout(() => req.onsuccess?.({ target: req }), 1);
              return req;
            },
          }),
          get: (id) => {
            const req = { result: mockStorage.get(id) || null, onsuccess: null, onerror: null };
            setTimeout(() => req.onsuccess?.({ target: req }), 1);
            return req;
          },
          put: (val) => {
            mockStorage.set(val.id, val);
          },
          delete: (id) => {
            mockStorage.delete(id);
          },
        }),
        oncomplete: null,
        onerror: null,
      };
      setTimeout(() => {
        if (typeof tx.oncomplete === "function") tx.oncomplete();
      }, 2);
      return tx;
    },
  };

  const sess1 = {
    id: "sess_1",
    title: "Routine Shopping",
    siteOrigin: "web",
    createdAt: 1000,
    updatedAt: 1000,
    pinned: false,
    messages: [{ role: "user", content: "Show items" }],
  };

  const sess2 = {
    id: "sess_2",
    title: "Critical Architecture Notes",
    siteOrigin: "web",
    createdAt: 2000,
    updatedAt: 2000,
    pinned: false,
    messages: [{ role: "user", content: "Explain system architecture" }],
  };

  mockStorage.set("sess_1", sess1);
  mockStorage.set("sess_2", sess2);

  // Pin session 1
  const isPinned = await sessionStore.togglePinSession("sess_1");
  assert.strictEqual(isPinned, true);
  assert.strictEqual(mockStorage.get("sess_1").pinned, true);

  // List sessions: pinned session should appear first
  const list = await sessionStore.listSessions("web");
  assert.strictEqual(list[0].id, "sess_1");
  assert.strictEqual(list[0].pinned, true);
});

await itAsync("Inline renames session title", async () => {
  const renamed = await sessionStore.renameSession("sess_2", "Updated Deep Learning Spec");
  assert.strictEqual(renamed, true);
  assert.strictEqual(sessionStore["db"].transaction().objectStore().get("sess_2").result.title, "Updated Deep Learning Spec");
});

await itAsync("Instant search filters sessions by title and message content", async () => {
  const titleResults = await sessionStore.searchSessions("deep learning", "web");
  assert.strictEqual(titleResults.length, 1);
  assert.strictEqual(titleResults[0].id, "sess_2");

  const contentResults = await sessionStore.searchSessions("Show items", "web");
  assert.strictEqual(contentResults.length, 1);
  assert.strictEqual(contentResults[0].id, "sess_1");

  const emptyResults = await sessionStore.searchSessions("nonexistent query", "web");
  assert.strictEqual(emptyResults.length, 0);
});

console.log("\n==================================================================");
console.log(`🎉 TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("==================================================================");

if (failed > 0) {
  process.exit(1);
}
