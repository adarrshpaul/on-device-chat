import assert from "node:assert/strict"; import { supportFor as s } from "../src/lib/llm/pageSupport.ts";
const md = `# Learn to drive\n## Get a licence\nApply for your first provisional driving licence £34 to £43\nYou must have an insurance policy that covers the car.\n## Payment\nThis park does not accept cash.\n## Versions\n| Version | Codename | End of life |\n| v22 | Jod | Dec 07, 2026 |\n| v20 | Iron | Mar 24, 2026 |\n## Team\nMeera Rao leads the clinic in Pune.`;
assert.equal(s("How much is car insurance?", "£34 to £43", md), null, "a price of something else");
assert.match(s("What does a provisional licence cost?", "It costs £34 to £43.", md).quote, /£34/);
assert.match(s("Can I pay with cash?", "Yes, you can pay with cash.", md).text, /does not accept cash/, "yes/no gets the page's sentence");
assert.ok(s("When does v22 end?", "It ends on Dec 07, 2026.", md)); assert.equal(s("When does v22 end?", "It ends on Mar 24, 2026.", md), null, "the row of another version");
assert.equal(s("Who leads the clinic?", "The clinic is led by Arjun Shah.", md), null, "a name not on the page"); assert.ok(s("Who leads the clinic?", "The clinic is led by Meera Rao.", md));
assert.ok(s("When does v20 end?", "The text states that v20 ends on March 24, 2026.", md).text.startsWith("V20 ends")); assert.equal(s("What is the codename?", "Codename", md), null, "only repeats the question");
assert.equal(s("Who is the mayor?", "Not found on page.", md), null); assert.equal(s("What is the capital of France?", "Paris", md), null); console.log("page support: ok");
