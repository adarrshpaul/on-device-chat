// Checks for lib/speechNormalize.ts: fillers, short social messages, action verbs, second person.
// Usage: node --experimental-strip-types tests/test_social_and_second_person.mjs
import { stripFillers, socialKind, socialReply, hasActionRequest, secondPerson } from "../src/lib/speechNormalize.ts";

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

// The user's case and its relatives: social, so no agent loop and no page action.
const greetings = ["Ah, hello.", "um hi", "Oh, hey!", "Uh... hello there", "okay hello", "Hmm, good morning", "hey there", "Hello."];
for (const t of greetings) eq(`greeting: ${t}`, socialKind(t), "greeting");
for (const t of ["okay thanks", "Um, thank you.", "Ah, thanks a lot!", "cheers"]) eq(`thanks: ${t}`, socialKind(t), "thanks");
for (const t of ["Hello, how are you?", "um how are you", "ah, how's it going"]) eq(`how: ${t}`, socialKind(t), "how");
for (const t of ["Who are you?", "ah, what's your name"]) eq(`who: ${t}`, socialKind(t), "who");
for (const t of ["bye", "Ok, goodbye."]) eq(`bye: ${t}`, socialKind(t), "bye");
for (const t of ["okay", "um", "Ah, okay.", "yeah", "hmm"]) eq(`ack: ${t}`, socialKind(t), "ack");

// Not social: a request, even if it starts with a greeting or a filler.
for (const t of ["hello, open the blog", "okay click the pricing link", "um add it to the cart", "hey scroll down", "what is on this page", "thanks, now go to checkout"])
  eq(`not social: ${t}`, socialKind(t), null);

// stripFillers
eq("strip: Ah, hello.", stripFillers("Ah, hello."), "hello");
eq("strip: stacked fillers", stripFillers("Um, uh, okay so, click the button!"), "click the button");
eq("strip keeps right click", stripFillers("right click the menu"), "right click the menu");
eq("strip keeps like this post", stripFillers("like this post"), "like this post");

// Action verbs: none in a greeting, so no click.
eq("no action: Ah, hello.", hasActionRequest("Ah, hello."), false);
eq("no action: the blue one", hasActionRequest("the blue one"), false);
eq("no action: pricing", hasActionRequest("pricing"), false);
for (const t of ["click the pricing link", "um, open the blog", "scroll down", "add it to the cart", "go to checkout", "show me the pricing", "type hello in the search box"])
  eq(`action: ${t}`, hasActionRequest(t), true);

// Every social reply is short, talks to the user, and never says "the user".
for (const k of ["greeting", "thanks", "how", "who", "bye", "ack"]) {
  const r = socialReply(k);
  eq(`reply ${k}: short and direct`, r.length <= 150 && !/the user/i.test(r), true);
}

// Second person
eq("2p: goal", secondPerson("The user's goal was to click on the heading."), "Your goal was to click on the heading.");
eq("2p: has", secondPerson("The user has clicked on the heading. The task is complete."), "You have clicked on the heading. The task is complete.");
eq("2p: wants", secondPerson("I think the user wants the pricing page."), "I think you want the pricing page.");
eq("2p: plain", secondPerson("Then the user clicked Save."), "Then you clicked Save.");
eq("2p: none", secondPerson("Added the keyboard to the cart."), "Added the keyboard to the cart.");

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
