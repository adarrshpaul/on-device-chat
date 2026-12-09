/** Text that looks like a secret is refused before it is stored. Best effort, not a guarantee. */

/** Known credential formats (from tqsearch files.py redact()): private keys, AWS, GitHub, OpenAI-style, Slack, Hugging Face, Google. */
const KEY_FORMATS = new RegExp(
  [
    "-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "\\bAKIA[0-9A-Z]{16}\\b",
    "\\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}",
    "\\bsk-[A-Za-z0-9_\\-]{20,}",
    "\\bxox[baprs]-[A-Za-z0-9\\-]{10,}",
    "\\bhf_[A-Za-z0-9]{30,}",
    "\\bAIza[0-9A-Za-z_\\-]{35}",
  ].join("|"),
);

export function looksSensitive(s: string): boolean {
  // 13-19 digits, optionally grouped by spaces or dashes (card numbers), or "password: ..." style secrets.
  return /(?:\d[ -]?){12,18}\d/.test(s) || /\b(password|passwd|pwd|cvv|cvc|iban|ssn|pin|api[_ -]?key|token|secret)\b\s*(?:is\s*)?[:=]?\s*\S{3,}/i.test(s) || KEY_FORMATS.test(s);
}
