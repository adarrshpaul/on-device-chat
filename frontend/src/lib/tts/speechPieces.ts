/**
 * Cuts a reply into the pieces that Kokoro makes one by one. Kokoro returns no sound before a piece is complete, and it needs
 * about 10 ms per letter (155 letters: 1.6 s). It plays about 65 ms per letter. So the first piece is short, and each later piece
 * is ready before the one before it ends. Cuts are only at commas and similar marks, or before a word that joins two phrases.
 */
import { splitSentences } from "./audioUtil.ts";

export interface SpeechPiece {
  text: string;
  /** False when the sentence goes on without a mark: the player then adds no extra pause. */
  pause: boolean;
}

const FIRST_MAX = 45;
const PIECE_MIN = 16;
const PIECE_MAX = 140;
/** A piece can be this many times longer than the one before it and still be ready in time (6 measured, with a margin). */
const GROWTH = 4;

const MARK = /[,;:\u2014]["')\]]?(?=\s)/g;
const CLAUSE = /\s(?=(?:that|which|who|where|when|while|because|but|and|or|so|if)\s)/gi;
const PHRASE = /\s(?=(?:with|for|from|in|on|at|by|into|to|about|as|than|over|under|through|near|between|after|before)\s)/gi;

/** The last cut of one kind that leaves a piece of min to max letters and a rest that is not a scrap. */
function cutAt(s: string, re: RegExp, max: number): number {
  let best = 0;
  for (const m of s.matchAll(re)) {
    const end = m.index! + m[0].trimEnd().length;
    if (end >= PIECE_MIN && end <= max && s.length - end >= 8) best = end;
  }
  return best;
}

export function speechPieces(text: string): SpeechPiece[] {
  const out: SpeechPiece[] = [];
  let max = FIRST_MAX;
  for (const sentence of splitSentences(text)) {
    let rest = sentence;
    while (rest.length > max) {
      const mark = cutAt(rest, MARK, max);
      const at = mark || cutAt(rest, CLAUSE, max) || cutAt(rest, PHRASE, max) || cutAt(rest, MARK, PIECE_MAX) || cutAt(rest, CLAUSE, PIECE_MAX);
      if (!at) break;
      const piece = rest.slice(0, at).trim();
      const marked = /[,;:\u2014]["')\]]?$/.test(piece);
      // The comma keeps the voice up. Without it the piece sounds like the end of the sentence.
      out.push({ text: marked ? piece : `${piece},`, pause: marked });
      rest = rest.slice(at).trim();
      max = Math.min(PIECE_MAX, Math.max(FIRST_MAX, piece.length * GROWTH));
    }
    out.push({ text: rest, pause: true });
    max = Math.min(PIECE_MAX, Math.max(FIRST_MAX, rest.length * GROWTH));
  }
  return out;
}
