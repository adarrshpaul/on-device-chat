/** Text that looks like a secret is refused before it is stored. */
export function looksSensitive(s: string): boolean {
  // 13-19 digits, optionally grouped by spaces or dashes (card numbers), or "password: ..." style secrets.
  return /(?:\d[ -]?){12,18}\d/.test(s) || /\b(password|passwd|pwd|cvv|cvc|iban|ssn|pin|api[_ -]?key|token|secret)\b\s*(?:is\s*)?[:=]?\s*\S{3,}/i.test(s);
}
