// Cuts for the Kokoro voice (src/lib/tts/speechPieces.ts). Usage: node --experimental-strip-types tests/test_speech_pieces.mjs
import assert from "node:assert/strict"; import test from "node:test"; import { speechPieces } from "../src/lib/tts/speechPieces.ts";
const LONG = "Adarrsh Paul builds industrial tools that run in a browser and AI that runs on your device: OpenPLC Web Studio, AASX Voyager, EdgeOperator, on-device-chat. On this page: OpenPLC Web Studio, AASX Voyager Web, EdgeOperator, More work, Writing, Experience.";
const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, "");
test("a short reply stays whole", () => assert.deepEqual(speechPieces("Shipping costs four dollars.").map((p) => p.text), ["Shipping costs four dollars."]));
test("a long first sentence starts with a short piece at a phrase", () => { const p = speechPieces(LONG); assert.equal(p[0].text, "Adarrsh Paul builds industrial tools,"); assert.equal(p[0].pause, false); });
test("no word is lost or changed", () => { for (const t of [LONG, "It costs 1,200 dollars and that is for the whole year, not for one month, as the page says."]) assert.equal(letters(speechPieces(t).map((p) => p.text).join(" ")), letters(t)); });
test("each piece can be ready before the one before it ends", () => { const p = speechPieces(LONG); for (let i = 1; i < p.length; i++) assert.ok(p[i].text.length <= Math.max(45, p[i - 1].text.length * 4) + 1, `${p[i - 1].text} -> ${p[i].text}`); });
test("numbers are not cut", () => assert.ok(speechPieces("The full yearly price that you pay is 1,200,000 rupees and the tax comes on top of it.").some((p) => p.text.includes("1,200,000"))));
test("a long run of words with no place to cut stays whole", () => { const t = "Supercalifragilistic extraordinarily incomprehensible multidimensional documentation."; assert.equal(speechPieces(t).length, 1); });
test("no tiny scraps", () => { for (const p of speechPieces(LONG)) assert.ok(p.text.length >= 8, p.text); });
