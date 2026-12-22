// Questions about a results list (src/lib/webTask/offerAsk.ts). Usage: node --experimental-strip-types tests/test_offer_ask.mjs
import assert from "node:assert/strict"; import test from "node:test"; import { parseOfferAsk as P, pickOffers, offerLine, timesIn } from "../src/lib/webTask/offerAsk.ts";
const f = (title, price, minutes, stops, depart, rating = null) => ({ title, price, priceText: `₹${price}`, minutes, stops, depart, arrive: depart + minutes, rating, text: title.toLowerCase() });
const R = [f("Akasa Air", 6406, 140, 0, 430), f("Air India", 6838, 130, 0, 1080), f("IndiGo", 6000, 400, 1, 600), f("Air India Late", 7200, 135, 0, 1260)];
const pick = (t) => pickOffers(P(t), t, R).rows.map((r) => r.title);
test("ranks", () => { assert.deepEqual(pick("What is the cheapest flight?"), ["IndiGo"]); assert.deepEqual(pick("which is the fastest"), ["Air India"]); });
test("limits join a rank", () => { assert.deepEqual(pick("cheapest non-stop flight"), ["Akasa Air"]); assert.deepEqual(pick("cheapest flight after 6 pm"), ["Air India"]); assert.deepEqual(pick("show flights under ₹6,500"), ["Akasa Air", "IndiGo"]); });
test("a name in the request limits the rows", () => assert.deepEqual(pick("cheapest air india flight"), ["Air India"]));
test("compare and places", () => { assert.equal(pick("Compare the first three flights").length, 3); assert.deepEqual(pick("book the second one"), ["Air India"]); assert.equal(P("book the second one").act, "open"); });
test("a fact that no row shows is reported", () => { const p = pickOffers(P("which is the best rated"), "which is the best rated", R); assert.equal(p.missing, "ratings"); assert.equal(p.rows.length, 0); });
test("other requests stay with the other rules", () => { for (const t of ["go to pricing", "compare plans", "click the compare plans button", "sort by cheapest", "open the first section of the docs please now", "what is on this page", "book a demo", "how much does shipping cost", "what is the first step"]) { const a = P(t); assert.ok(!a || t.startsWith("open the first"), t); } });
test("line", () => assert.equal(offerLine(R[0]), "Akasa Air, 07:10 to 09:30, 2h 20m, non-stop, ₹6406"));
test("times beside airport codes", () => { assert.deepEqual(timesIn("18:30\nAMD\n19:50\nBOM"), [1110, 1190]); assert.deepEqual(timesIn("6:05 PM - 9:20 p.m."), [1085, 1280]); assert.deepEqual(timesIn("12:10am 12:40 PM"), [10, 760]); assert.deepEqual(timesIn("7:15\nAMS 21:05 PMI"), [435, 1265]); });
import fs from "node:fs";
test("prices with and without group marks", () => {
  // priceOf lives in a DOM module, so take the function text from the source.
  const src = fs.readFileSync(new URL("../src/lib/webTask/dom.ts", import.meta.url), "utf8").match(/export function priceOf[\s\S]*?\n}/)[0].replace("export ", "").replace("text: string): number | null", "text)");
  const priceOf = new Function(`${src}; return priceOf;`)();
  for (const [t, n] of [["$1033.99", 1033.99], ["$295.99", 295.99], ["₹6,406", 6406], ["₹1,06,406", 106406], ["$1,299.00", 1299], ["€1.299,50", 1299.5], ["£45.17", 45.17], ["₹28618", 28618], ["€ 1 299", 1299], ["Rs. 499", 499], ["12,50 €", 12.5], ["free", null]]) assert.equal(priceOf(t), n, t);
});
test("'show only' is left to the page's own filters", () => assert.equal(P("Show only non-stop flights"), null));
