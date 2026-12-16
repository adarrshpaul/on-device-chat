// Checks for lib/spokenAnswer.ts (spoken yes/no and the short lines the voice loop says).
// Usage: node --experimental-strip-types tests/test_spoken_answer.mjs
import { parseSpokenAnswer, toSpoken, spokenPlanLine, spokenDoneLine } from "../src/lib/spokenAnswer.ts";

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

// yes
for (const t of ["Yes.", "yeah", "Do it!", "Go ahead.", "okay", "Yes, please.", "Sounds good", "  YES  "]) eq(`yes: ${t}`, parseSpokenAnswer(t), "yes");
// no
for (const t of ["No.", "nope", "Cancel that", "don't", "Do not do it", "never mind", "Yes, wait.", "not yet", "stop"]) eq(`no: ${t}`, parseSpokenAnswer(t), "no");
// unclear: never approve on a long or odd sentence
for (const t of ["", "...", "yes but only for the second one", "maybe", "I think so", "uh", "what", "yes the cheap one please"]) eq(`unclear: ${JSON.stringify(t)}`, parseSpokenAnswer(t), "unclear");
// A yes inside a longer sentence must not approve.
eq("long sentence with yes is not yes", parseSpokenAnswer("yes I guess you could do that if it is safe") === "yes", false);

eq("toSpoken strips marks and markdown", toSpoken("✓ Added **Wireless Keyboard** to the cart. More text."), "Added Wireless Keyboard to the cart.");
eq("toSpoken drops links", toSpoken("Opened https://example.com/blog now."), "Opened now.");
eq("toSpoken caps length at a word", toSpoken("word ".repeat(80), 60).length <= 61, true);
eq("toSpoken empty", toSpoken("✓ "), "");

eq("plan one step", spokenPlanLine(['search for "keyboard"']), `Okay, I'll search for "keyboard".`);
eq("plan many steps", spokenPlanLine(["open the blog", "scroll to the end"]), "Okay, 2 steps. First, open the blog.");
eq("plan none", spokenPlanLine([]), "");

eq("done ok with note", spokenDoneLine({ allOk: true, needsChoice: false, lastNote: "✓ Added the keyboard to the cart." }), "Added the keyboard to the cart.");
eq("done ok without note", spokenDoneLine({ allOk: true, needsChoice: false }), "Done.");
eq("done failed", spokenDoneLine({ allOk: false, needsChoice: false, lastNote: "✗ I can't find the Pay button." }), "I stopped. I can't find the Pay button.");
eq("done failed without note", spokenDoneLine({ allOk: false, needsChoice: false }), "I stopped before I finished.");
eq("needs choice", spokenDoneLine({ allOk: false, needsChoice: true, lastNote: "? Three laptops match." }), "I need you to choose. Three laptops match.");

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
