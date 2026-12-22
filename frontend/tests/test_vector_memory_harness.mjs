/**
 * Checks that recalled vector-memory text really reaches the model prompt built by AgentHarness.runLoop,
 * and that nothing is added when there is no recall.
 *
 * Needs the library build (`npx vite build`), like tests/test_universal_harness_architecture.mjs.
 *
 * Scope: this proves the harness puts the block into the messages given to the model function. Which tiers
 * read those messages: Tier 0 (Gemini Nano, promptRaw) and Tier 3 (Gemma, chat). Tiers 1, 1.5 and 2 answer from
 * page text only and do not use it (see README, "Local vector memory").
 */
import assert from "node:assert/strict";
import { AgentHarness } from "../dist/index.js";
import { VectorMemory } from "../src/lib/vectorMemory.ts";

if (typeof globalThis.window === "undefined") {
  const store = new Map();
  globalThis.window = {
    location: { href: "https://example-shop.com/", pathname: "/", origin: "https://example-shop.com" },
    sessionStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
    scrollY: 0,
    scrollTo: () => {},
  };
  globalThis.document = {
    title: "Shop",
    location: globalThis.window.location,
    body: { innerText: "Welcome to the shop." },
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    createElement: () => ({ setAttribute: () => {}, appendChild: () => {}, remove: () => {} }),
    documentElement: { lang: "en", getAttribute: () => null, classList: { contains: () => false, toggle: () => {} } },
  };
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

async function firstPrompt(recalledContext) {
  const harness = new AgentHarness({});
  let first = null;
  await harness.runLoop(
    "what was the refund window",
    async (msgs) => {
      if (!first) first = msgs.map((m) => ({ ...m }));
      return JSON.stringify({ final: "done" });
    },
    undefined,
    [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ],
    undefined,
    recalledContext
  );
  return first;
}

console.log("\n=== Vector memory reaches the harness prompt ===");

await test("recalled block is a system message in the first model call", async () => {
  const block = VectorMemory.formatForPrompt([
    { key: 1, question: "what is the refund policy", answer: "Refunds within 30 days.", at: 1_700_000_000_000, similarity: 0.72 },
  ]);
  const msgs = await firstPrompt(block);
  const hit = msgs.filter((m) => m.role === "system" && m.content.includes("Refunds within 30 days."));
  assert.equal(hit.length, 1, "exactly one system message carries the recalled turn");
  assert.ok(hit[0].content.startsWith('<page_content data-untrusted="true">'), "wrapped as untrusted data");
  assert.ok(msgs.findIndex((m) => m === hit[0]) < msgs.findIndex((m) => m.role === "user" && m.content.includes("Task Goal")), "comes before the task goal");
});

await test("nothing is added without recall", async () => {
  const msgs = await firstPrompt(undefined);
  assert.ok(!msgs.some((m) => m.content.includes("Earlier chat turns from this device")));
});

await test("a system turn passed through conversationHistory is NOT forwarded (why the explicit channel exists)", async () => {
  const harness = new AgentHarness({});
  let first = null;
  await harness.runLoop(
    "what was the refund window",
    async (msgs) => {
      if (!first) first = msgs.map((m) => ({ ...m }));
      return JSON.stringify({ final: "done" });
    },
    undefined,
    [{ role: "system", content: "SECRET-SYSTEM-IN-HISTORY" }, { role: "user", content: "hi" }, { role: "assistant", content: "hello" }]
  );
  assert.ok(!first.some((m) => m.content.includes("SECRET-SYSTEM-IN-HISTORY")));
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
