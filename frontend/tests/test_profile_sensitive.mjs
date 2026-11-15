import { looksSensitive } from "../src/lib/memory/sensitive.ts";
const yes = ["card 4111 1111 1111 1111", "4111-1111-1111-1111", "4111111111111111", "my password: hunter22", "cvv 123x", "api key = sk-abcdef", "pin is 1234"];
const no = ["ship to my office", "prefer Acme brand", "budget under $100", "call me Alex", "order 12345"];
let f = 0;
for (const s of yes) if (!looksSensitive(s)) { f++; console.log("  FAIL should flag:", s); }
for (const s of no) if (looksSensitive(s)) { f++; console.log("  FAIL should not flag:", s); }
console.log(`${yes.length + no.length - f} passed, ${f} failed`); process.exitCode = f ? 1 : 0;
