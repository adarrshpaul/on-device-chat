/**
 * KittenTTS 2 nano text front end (English), SIMPLIFIED, plus the .npz voice reader. No imports, so Node tests can load it.
 *
 * The official front end is tts_norm -> misaki lexicon -> CMUdict -> a small BART G2P. This file uses only the CMUdict
 * stage (g2p/cmu_misaki_us.json from the model repo), a small normaliser (prices, numbers, percent) and three guess
 * rules (camelCase parts, acronym letters, two joined words). The BART stage is not ported. A word that none of these
 * can say is returned in `missing`; the caller must not drop it silently. Function words keep full stress
 * (misaki would reduce "to" -> tə).
 */

export const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** Letter names in the model's (misaki) phoneme alphabet, for acronyms such as "ANC" or "USB". */
export const LETTERS: Record<string, string> = {
  a: "ˈA", b: "bˈi", c: "sˈi", d: "dˈi", e: "ˈi", f: "ˈɛf", g: "ʤˈi", h: "ˈAʧ", i: "ˈI", j: "ʤˈA", k: "kˈA", l: "ˈɛl", m: "ˈɛm",
  n: "ˈɛn", o: "ˈO", p: "pˈi", q: "kjˈu", r: "ˈɑɹ", s: "ˈɛs", t: "tˈi", u: "jˈu", v: "vˈi", w: "dˈʌbəljˌu", x: "ˈɛks", y: "wˈI", z: "zˈi",
};

/** 0 .. 999,999,999,999 in words. */
export function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e12) return String(n).split("").map((d) => ONES[Number(d)] ?? "").join(" ");
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numberToWords(n % 100) : "");
  for (const [v, w] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const) {
    if (n >= v) return numberToWords(Math.floor(n / v)) + " " + w + (n % v ? " " + numberToWords(n % v) : "");
  }
  return String(n);
}

/** Small text normaliser: prices, decimals, plain numbers, percent, ampersand. Not the official tts_norm. */
export function normalizeForKitten(text: string): string {
  return text
    .replace(/[$€£₹]\s?(\d[\d,]*)(?:\.(\d{1,2}))?/g, (_m, a: string, c?: string) => {
      const sym = _m.trim()[0];
      const unit = sym === "$" ? "dollar" : sym === "€" ? "euro" : sym === "£" ? "pound" : "rupee";
      const whole = Number(a.replace(/,/g, ""));
      const cents = c ? Number(c.padEnd(2, "0")) : 0;
      return `${numberToWords(whole)} ${unit}${whole === 1 ? "" : "s"}` + (cents ? ` and ${numberToWords(cents)} cent${cents === 1 ? "" : "s"}` : "");
    })
    .replace(/(\d+)\.(\d+)/g, (_m, a: string, b: string) => `${numberToWords(Number(a))} point ${b.split("").map((d) => ONES[Number(d)]).join(" ")}`)
    .replace(/\d{1,3}(?:,\d{3})+|\d+/g, (m) => (m.length > 12 ? m.split("").map((d) => ONES[Number(d)]).join(" ") : numberToWords(Number(m.replace(/,/g, "")))))
    .replace(/%/g, " percent")
    .replace(/&/g, " and ");
}

/** Reads one float32 .npy array from an uncompressed (stored) .npz zip. */
export function readNpz(buf: ArrayBuffer, name: string): { data: Float32Array; shape: number[] } {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let p = 0;
  while (p + 30 <= u8.length && dv.getUint32(p, true) === 0x04034b50) {
    const method = dv.getUint16(p + 8, true);
    let size = dv.getUint32(p + 18, true);
    const nameLen = dv.getUint16(p + 26, true);
    const extraLen = dv.getUint16(p + 28, true);
    const fname = new TextDecoder().decode(u8.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen + extraLen;
    if (size === 0xffffffff) {
      // zip64 extra field: [id 0x0001][len][uncompressed u64][compressed u64]
      let q = p + 30 + nameLen;
      while (q < start) {
        const id = dv.getUint16(q, true);
        const len = dv.getUint16(q + 2, true);
        if (id === 1) size = Number(dv.getBigUint64(q + 12, true));
        q += 4 + len;
      }
    }
    if (method !== 0) throw new Error(`npz entry ${fname} is compressed; only stored entries are supported`);
    if (fname === name || fname === `${name}.npy`) {
      const npy = u8.subarray(start, start + size);
      const major = npy[6];
      const hlen = major === 1 ? npy[8] | (npy[9] << 8) : new DataView(npy.buffer, npy.byteOffset + 8, 4).getUint32(0, true);
      const hstart = major === 1 ? 10 : 12;
      const header = new TextDecoder().decode(npy.subarray(hstart, hstart + hlen));
      if (!header.includes("'<f4'")) throw new Error(`npz entry ${fname}: expected float32, header ${header}`);
      const shape = (header.match(/\(([^)]*)\)/)?.[1] || "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
      const off = npy.byteOffset + hstart + hlen;
      const data = new Float32Array(npy.buffer.slice(off, off + shape.reduce((a, b) => a * b, 1) * 4));
      return { data, shape };
    }
    p = start + size;
  }
  throw new Error(`npz has no entry ${name}`);
}

export type Lexicon = Record<string, string>;

/** One spelled word from the lexicon (also possessive 's and hyphen parts), else null. */
export function lexWord(lex: Lexicon, w: string): string | null {
  const lw = w.toLowerCase();
  if (lex[lw]) return lex[lw];
  if (lw.endsWith("'s") && lex[lw.slice(0, -2)]) {
    const stem = lex[lw.slice(0, -2)];
    const last = stem[stem.length - 1];
    return stem + ("ptkfθ".includes(last) ? "s" : "szʃʒʧʤ".includes(last) ? "ᵻz" : "z");
  }
  if (lw.includes("-")) {
    const parts = lw.split("-").filter(Boolean).map((p) => lexWord(lex, p));
    return parts.every(Boolean) ? parts.join(" ") : null;
  }
  return null;
}

/**
 * A word the lexicon does not have: camelCase parts ("EdgeOperator"), an all-capitals acronym spelled out ("ANC"),
 * or two lexicon words joined ("smartwatch"). Returns null when none of these works.
 */
export function guessWord(lex: Lexicon, w: string): string | null {
  const camel = w.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ");
  if (camel.length > 1) {
    const parts = camel.map((p) => lexWord(lex, p) ?? guessWord(lex, p));
    if (parts.every(Boolean)) return parts.join(" ");
  }
  if (/^[A-Z]{2,5}s?$/.test(w)) return w.replace(/s$/, "").toLowerCase().split("").map((c) => LETTERS[c]).join(" ") + (w.endsWith("s") ? "z" : "");
  const lw = w.toLowerCase();
  for (let i = lw.length - 3; i >= 3; i--) {
    const a = lexWord(lex, lw.slice(0, i));
    const b = a && lexWord(lex, lw.slice(i));
    if (a && b) return `${a} ${b}`;
  }
  return null;
}

/** Text -> phoneme string. Punctuation sticks to the word before it, as misaki writes it. */
export function kittenG2P(lex: Lexicon, text: string): { phonemes: string; missing: string[] } {
  const out: string[] = [];
  const missing: string[] = [];
  const clean = normalizeForKitten(text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\u2019/g, "'"));
  for (const m of clean.matchAll(/([A-Za-z][A-Za-z'-]*)|([;:,.!?\u2014\u2026])/g)) {
    if (m[1]) {
      const w = m[1].replace(/^[-']+|[-']+$/g, "");
      if (!w) continue;
      const ps = lexWord(lex, w) ?? guessWord(lex, w);
      if (ps) out.push(ps);
      else missing.push(m[1]);
    } else if (m[2] && out.length) out[out.length - 1] += m[2];
  }
  return { phonemes: out.join(" "), missing };
}
