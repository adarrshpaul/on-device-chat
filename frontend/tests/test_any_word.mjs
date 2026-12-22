// Kokoro text front end (src/lib/tts/anyWord.ts) with a small word list. Usage: node --experimental-strip-types tests/test_any_word.mjs
import assert from "node:assert/strict"; import test from "node:test"; import { sayAnyG2P, writeOut } from "../src/lib/tts/anyWord.ts";
const lex = { go: "ɡˈO", to: "tˈu", pricing: "pɹˈIsɪŋ", doctor: "dˈɑktəɹ", is: "ˈɪz", open: "ˈOpən", friend: "fɹˈɛnd", the: "ðə", at: "ˈæt", five: "fˈIv", am: "ˈæm" };
const say = (t) => sayAnyG2P(lex, t);
test("a name that is not in the list is spoken", () => { const r = say("Uluru is open."); assert.deepEqual(r.missing, []); assert.match(r.phonemes, /^ul.*u /); });
test("letters without a vowel are spelled", () => assert.equal(say("npm").phonemes, "ˈɛn pˈi ˈɛm"));
test("another script is reported, not dropped", () => assert.deepEqual(say("नमस्ते friend").missing, ["नमस्ते"]));
test("small words are weak inside a sentence, full at the end", () => { assert.equal(say("go to pricing").phonemes, "ɡˈO tə pɹˈIsɪŋ"); assert.equal(say("go to").phonemes, "ɡˈO tˈu"); });
test("titles do not end a sentence", () => assert.equal(writeOut("Dr. Rao is open."), "doctor Rao is open."));
test("ordinals, times and units", () => { assert.equal(writeOut("21st"), "twenty first"); assert.equal(writeOut("20th"), "twentieth"); assert.equal(writeOut("9:05"), "9 oh 5"); assert.equal(writeOut("12 km"), "12 kilometers"); });
test("am after a number is spelled, the verb is not", () => { assert.equal(say("5 am").phonemes, "fˈIv ˈA ˈɛm"); assert.equal(say("am open").phonemes, "ˈæm ˈOpən"); });
test("no word gives an empty sound", () => { for (const w of ["Netaji", "Hooghly", "SQLite", "sixafive", "lateralis", "Tritton", "x", "Adarrsh"]) assert.ok(say(w).phonemes.length > 0, w); });
