// Checks for lib/pageAnswer.ts (short answers in the page's own words) and spokenReply.
// Usage: node --experimental-strip-types tests/test_page_answer.mjs
import { isPageQuestion, pickAnswer, splitSentences } from "../src/lib/pageAnswer.ts";
import { spokenReply } from "../src/lib/spokenAnswer.ts";
let pass = 0, fail = 0;
const eq = (n, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`); };
for (const q of ["How much is it?", "what does it cost", "Is there parking", "Tell me about returns", "Hey, when do you open?", "Who's the owner"]) eq(`question: ${q}`, isPageQuestion(q), true);
for (const q of ["Go to pricing", "Click the buy button", "Can you click the menu?", "could you please open the cart", "show me the line-up", "Add two to the cart", ""]) eq(`not a question: ${q}`, isPageQuestion(q), false);
eq("sentences keep titles and decimals", splitSentences("Dr. Rao is in. The fee is 1.5 euros. Ask us."), ["Dr. Rao is in.", "The fee is 1.5 euros.", "Ask us."]);
const u = (heading, ...t) => t.map((text) => ({ text, heading }));
const page = [...u("Entry", "Adults pay 9 euros.", "Entry is free for members."), ...u("Releases", "v7: Elm, 2 May 2024", "v8: Oak, 6 June 2025"), ...u("Tower", "Length: 90 m", "It was built 40 years ago.", "How tall is the tower?"), ...u("Pets", "Dogs are not allowed.")];
const a = (q) => pickAnswer(q, page)?.text ?? null;
eq("price", a("How much do adults pay?"), "Adults pay 9 euros.");
eq("number must match", a("When was version 8 released?"), "v8: Oak, 6 June 2025");
const cells = [["7", "2 May 8"], ["8", "6 June 7"]].flatMap(([v, d]) => [{ text: `v${v}, Released: ${d}`, heading: "Releases", label: `v${v}` }]);
eq("number names the row, not a date in it", pickAnswer("When was version 8 released?", cells)?.text ?? null, "v8, Released: 6 June 7");
eq("no line for that number", a("When was version 9 released?"), null);
eq("how long is a thing", a("How long is the tower?"), "Length: 90 m");
eq("a question is not an answer", a("How tall is the tower?"), null);
eq("plural and singular", a("Can I bring a dog?"), "Dogs are not allowed.");
eq("not on the page", a("Who is the sponsor?"), null);
eq("no price for it on the page", a("How much is a dog?"), null);
eq("spoken: source line left out", spokenReply('Shipping costs four dollars.\n\n_From "Shipping" on this page._'), "Shipping costs four dollars.");
eq("spoken: marks, emoji and selectors left out", spokenReply("📍 Here is **Pricing** (`#pricing`)."), "Here is Pricing.");
eq("spoken: list becomes sentences", spokenReply("**Shop**\n\n• On this page: A, B\n"), "Shop. On this page: A, B.");
eq("spoken: stops at a sentence end", spokenReply("One short sentence that is here. " + "x".repeat(300), 80), "One short sentence that is here.");
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
