// Trip check on a fare review page (src/lib/trip/reviewText.ts). Usage: node --experimental-strip-types tests/test_trip_review.mjs
import assert from "node:assert/strict"; import test from "node:test"; import { reviewTrip } from "../src/lib/trip/reviewText.ts"; import { tripTurn } from "../src/lib/trip/tripAsk.ts";
const trip = tripTurn(null, "Delhi to Mumbai on 15 January", "2026-12-22").state.trip;
const chosen = { line: "Akasa Air QP1805, 07:10 to 09:30, ₹6,406", title: "Akasa", price: 6406, depart: 430, arrive: 570 };
const page = "Fare Summary\n1 Traveller\nFare Type\nPartially Refundable\nBase Fare\n₹4,620\nInstant Off\n-₹415\nTotal Amount\n₹5,991\nFri, 15 Jan\n07:10\nDEL - New Delhi\nFri, 15 Jan\n09:30\nBOM - Mumbai\nCabin :\n7 kg per adult\nCheck-in :\n15 kg per adult\nI don't want Free Cancellation. Pay ₹3,999 fee if you cancel or reschedule";
const R = (t = page, tr = trip, sel = []) => reviewTrip(t, tr, chosen, sel);
test("a matching page has no warning", () => { const r = R(); assert.deepEqual(r.wrong, []); assert.equal(r.total, "₹5,991"); assert.equal(r.facts.filter((f) => /bag/.test(f)).length, 2); assert.ok(r.facts.some((f) => f.includes("₹3,999"))); });
test("a wrong date is reported", () => assert.match(R(page.replaceAll("15 Jan", "16 Jan")).wrong.join(), /Friday 15 January/));
test("another airport of the city is reported", () => assert.match(R(page.replace("BOM", "NMI")).wrong.join(), /NMI/));
test("a changed time is reported", () => assert.match(R(page.replace("07:10", "17:10")).wrong.join(), /07:10/));
test("a higher price is reported", () => assert.match(R(page.replace("₹5,991", "₹6,999")).wrong.join(), /more than the listed/));
test("a wrong number of travellers is reported", () => assert.match(R(page, { ...trip, adults: 2 }).wrong.join(), /shows 1, you asked for 2/));
test("a ticked extra is reported", () => assert.match(R(page, trip, ["Insurance ₹199"]).wrong.join(), /Insurance/));
test("a page without the facts is not called right", () => { const r = R("Welcome to our site"); assert.equal(r.ok.length, 0); assert.ok(r.unknown.length >= 3); });
test("US page: month first and pm times", () => { const t = tripTurn(null, "New York to Los Angeles on January 20", "2026-12-22").state.trip; const r = reviewTrip("New York JFK to Los Angeles LAX\nWed, Jan 20\n6:05 PM - 9:20 PM\nTotal $218.40", t, { line: "Delta, $218", title: "Delta", price: 218.4, depart: 1085, arrive: 1280 }, []); assert.deepEqual(r.wrong, []); assert.equal(r.total, "$218.40"); });
test("a flight to a nearby city is reported", () => assert.match(R("DEL - AUH\n" + page).wrong.join(), /Abu Dhabi/));
