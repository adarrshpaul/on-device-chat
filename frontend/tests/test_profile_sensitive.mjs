import { looksSensitive } from "../src/lib/memory/sensitive.ts";
const yes = ["card 4111 1111 1111 1111", "4111-1111-1111-1111", "4111111111111111", "my password: hunter22", "cvv 123x", "api key = sk-abcdef", "pin is 1234",
  // Key formats (no label word around them), test values only:
  "-----BEGIN RSA PRIVATE KEY-----\nMIIEow", "here AKIAABCDEFGHIJKLMNOP ok", "ghp_" + "a".repeat(36), "github_pat_" + "B".repeat(30),
  "use sk-" + "x".repeat(32), "xoxb-" + "1234567890-abc", "hf_" + "Q".repeat(34), "AIza" + "S".repeat(35)];
const no = ["ship to my office", "prefer Acme brand", "budget under $100", "call me Alex", "order 12345", "ask about the GitHub pricing", "skip the AWS console", "a ghost story"];
let f = 0;
for (const s of yes) if (!looksSensitive(s)) { f++; console.log("  FAIL should flag:", s); }
for (const s of no) if (looksSensitive(s)) { f++; console.log("  FAIL should not flag:", s); }
console.log(`${yes.length + no.length - f} passed, ${f} failed`); process.exitCode = f ? 1 : 0;
