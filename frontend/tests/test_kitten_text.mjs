// KittenTTS text front end (src/lib/tts/kittenText.ts): numbers, prices, acronyms, joined words, missing-word
// reporting, and the .npz voice reader. No model and no network.
// Lexicon: benchmarks/voice/models/kitten/g2p/cmu_misaki_us.json when present (downloaded by the voice benchmark),
// else a small built-in subset that covers the words below.
import fs from "node:fs";
import { numberToWords, normalizeForKitten, kittenG2P, readNpz } from "../src/lib/tts/kittenText.ts";

let pass = 0, fail = 0;
const t = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(ok ? "  ok" : "  FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

// ---- numbers and normaliser -----------------------------------------------------------------------------------
t("0", numberToWords(0), "zero");
t("15", numberToWords(15), "fifteen");
t("42", numberToWords(42), "forty two");
t("129", numberToWords(129), "one hundred twenty nine");
t("1200", numberToWords(1200), "one thousand two hundred");
t("3,000,005", numberToWords(3000005), "three million five");
t("price $129.99", normalizeForKitten("$129.99"), "one hundred twenty nine dollars and ninety nine cents");
t("price $1", normalizeForKitten("$1"), "one dollar");
t("price €5.5", normalizeForKitten("€5.5"), "five euros and fifty cents");
t("1,200 items", normalizeForKitten("1,200 items"), "one thousand two hundred items");
t("decimal 3.5", normalizeForKitten("3.5 stars"), "three point five stars");
t("percent", normalizeForKitten("20% off"), "twenty percent off");
t("ampersand", normalizeForKitten("Tom & Jerry"), "Tom  and  Jerry");

// ---- G2P -----------------------------------------------------------------------------------------------------
const LEX_FILE = new URL("../../benchmarks/voice/models/kitten/g2p/cmu_misaki_us.json", import.meta.url);
const real = process.env.KITTEN_LEX !== "builtin" && fs.existsSync(LEX_FILE);
const lex = real ? JSON.parse(fs.readFileSync(LEX_FILE, "utf8")) : {
  i: "ˈI", added: "ˈædᵻd", the: "ðə", wireless: "wˈIəɹləs", keyboard: "kˈibˌɔɹd", to: "tˈu", your: "jˈɔɹ", cart: "kˈɑɹt",
  edge: "ˈɛʤ", operator: "ˈɑpəɹˌATəɹ", smart: "smˈɑɹt", watch: "wˈɑʧ", it: "ˈɪt", costs: "kˈɔsts", one: "wˈʌn",
  hundred: "hˈʌndɹəd", twenty: "twˈɛnti", nine: "nˈIn", dollars: "dˈɑləɹz", and: "ˈænd", ninety: "nˈInti", cents: "sˈɛnts",
  add: "ˈæd", has: "hˈæz", headphones: "hˈɛdfˌOnz", with: "wˈɪð",
};
console.log(`  (lexicon: ${real ? "model repo file" : "built-in subset"})`);
const g = (s) => kittenG2P(lex, s);
t("benchmark sentence T1", g("I added the wireless keyboard to your cart.").phonemes, "ˈI ˈædᵻd ðə wˈIəɹləs kˈibˌɔɹd tˈu jˈɔɹ kˈɑɹt.");
t("price is spoken, nothing missing", g("It costs $129.99.").missing, []);
t("camelCase brand", g("EdgeOperator").missing, []);
t("camelCase phonemes", g("EdgeOperator").phonemes, `${lex.edge} ${lex.operator}`);
t("acronym ANC spelled", g("ANC").phonemes, "ˈA ˈɛn sˈi");
t("joined words", g("smartwatch").phonemes, `${lex.smart} ${lex.watch}`);
t("possessive", g("keyboard's").phonemes, `${lex.keyboard}z`);
t("unknown word is reported, not hidden", g("Add the Zqxvbn to your cart").missing, ["Zqxvbn"]);
t("unknown word keeps the rest", g("Zqxvbn cart").phonemes, lex.cart);
t("punctuation sticks to the word", g("your cart, I added").phonemes, `${lex.your} ${lex.cart}, ${lex.i} ${lex.added}`);

// ---- .npz reader ---------------------------------------------------------------------------------------------
function npy(shape, values) {
  let header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${shape.join(", ")}${shape.length === 1 ? "," : ""}), }`;
  const pad = 64 - ((10 + header.length + 1) % 64);
  header += " ".repeat(pad % 64) + "\n";
  const h = Buffer.from(header, "latin1");
  const pre = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, h.length & 255, h.length >> 8]);
  return Buffer.concat([pre, h, Buffer.from(new Float32Array(values).buffer)]);
}
function storedZip(entries) {
  const parts = [];
  for (const [name, data] of entries) {
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, n, data);
  }
  parts.push(Buffer.from([0x50, 0x4b, 0x05, 0x06])); // start of the central directory: the reader stops here
  const b = Buffer.concat(parts);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const zip = storedZip([["anna.npy", npy([2, 3], [1, 2, 3, 4, 5, 6])], ["eleanor.npy", npy([2, 2], [0.5, -0.5, 1.5, -1.5])]]);
const e = readNpz(zip, "eleanor");
t("npz second entry shape", e.shape, [2, 2]);
t("npz second entry data", Array.from(e.data), [0.5, -0.5, 1.5, -1.5]);
t("npz first entry", Array.from(readNpz(zip, "anna.npy").data), [1, 2, 3, 4, 5, 6]);
let threw = ""; try { readNpz(zip, "nobody"); } catch (err) { threw = err.message; }
t("npz missing entry throws", threw, "npz has no entry nobody");

console.log(`kitten text: ${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
