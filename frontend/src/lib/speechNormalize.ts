/**
 * Plain-text helpers for what people say. Pure functions, no browser APIs.
 *
 * - stripFillers: "Ah, hello." -> "hello". Removes leading speech fillers and punctuation before any intent check.
 * - socialKind / socialReply: short social messages (hello, thanks, how are you, who are you, bye) get a short
 *   reply and never go to the agent loop.
 * - hasActionRequest: true only if the message contains an action verb. A message without one must never become a click.
 * - secondPerson: "The user's goal was ..." -> "Your goal was ...". Replies talk to the user, not about the user.
 */

const PUNCT = "\\s,.!?…;:'\"“”‘’()\\-";
const LEADING_FILLER = new RegExp(
  `^(?:(?:ah+|aha|oh+|ooh+|um+|uh+|er+m?|hm+|mm+|mhm|well|so|okay|ok|alright|all right|you know|i mean|yeah|yep|yes|please)(?=[${PUNCT}]|$)[${PUNCT}]*)+`,
  "i",
);

/** Lower-case, no leading fillers or punctuation, no trailing punctuation, single spaces. */
export function stripFillers(text: string): string {
  let t = text.toLowerCase().replace(/[’‘]/g, "'").trim();
  t = t.replace(new RegExp(`^[${PUNCT}]+`), "");
  t = t.replace(LEADING_FILLER, "");
  t = t.replace(new RegExp(`[${PUNCT}]+$`), "");
  return t.replace(/\s+/g, " ").trim();
}

/** Removes only a leading filler ("um, ", "Ah, ", "okay so "). Keeps case, inner text and the end. For goals that go to the planner. */
export function stripLeadingFiller(text: string): string {
  const lead = new RegExp(LEADING_FILLER.source, "i");
  const t = text.trim().replace(new RegExp(`^[${PUNCT}]+`), "");
  const next = t.replace(lead, "");
  // Keep the original if the filler was the whole message.
  return next.trim() ? next.trim() : text.trim();
}

export type SocialKind = "greeting" | "thanks" | "how" | "who" | "bye" | "ack";

const GREETING = /^(?:hi|hello|hey|hiya|howdy|yo|greetings|good (?:morning|afternoon|evening|day)|hi there|hello there|hey there)(?: (?:there|again|everyone|all|assistant|buddy|friend|edge ?operator))?$/;
const THANKS = /^(?:thanks|thank you|thank you (?:so|very) much|thanks (?:a lot|so much|again)|many thanks|cheers|much appreciated|thx|ty|great,? thanks|nice,? thanks)$/;
const HOW = /^(?:how are you(?: doing| today)?|how'?s it going|how is it going|how do you do|what'?s up|how have you been)$/;
const WHO = /^(?:who are you|what are you|what'?s your name|what is your name|who made you|who built you|are you (?:a )?(?:bot|robot|ai|real))$/;
const BYE = /^(?:bye|goodbye|good ?night|see you(?: later)?|talk to you later|that'?s all|that is all|i'?m done|never ?mind)$/;
const ACK = /^(?:ok|okay|alright|cool|nice|great|good|fine|sure|got it|i see|understood|makes sense|perfect|awesome|wow|hmm+|mm+|uh huh|no|nope|yes|yeah|yep)$/;

/**
 * Names a short social message, or null. The whole message must be social: "hello, open the blog" is not.
 * A bare filler such as "okay" or "um" counts as an acknowledgement.
 */
export function socialKind(text: string): SocialKind | null {
  const raw = text.toLowerCase().replace(/[’‘]/g, "'").trim();
  const t = stripFillers(text);
  if (!t) return /[a-z]/.test(raw) && raw.split(/\s+/).length <= 4 ? "ack" : null;
  if (t.split(" ").length > 8) return null;
  if (GREETING.test(t)) return "greeting";
  if (THANKS.test(t)) return "thanks";
  if (HOW.test(t)) return "how";
  if (WHO.test(t)) return "who";
  if (BYE.test(t)) return "bye";
  if (ACK.test(t)) return "ack";
  // "hello, how are you": a greeting followed by one more social phrase. The rest decides.
  const m = t.match(/^(?:hi|hello|hey|good (?:morning|afternoon|evening))[,.!?\s]+(.+)$/);
  if (m) {
    const rest = stripFillers(m[1]);
    if (THANKS.test(rest)) return "thanks";
    if (HOW.test(rest)) return "how";
    if (WHO.test(rest)) return "who";
  }
  return null;
}

/** One or two short sentences. They speak to the user and do not claim anything about the page. */
export function socialReply(kind: SocialKind): string {
  switch (kind) {
    case "greeting":
      return "Hello! Tell me what you would like to do on this page.";
    case "thanks":
      return "You're welcome.";
    case "how":
      return "I'm running fine. What would you like to do on this page?";
    case "who":
      return "I'm the assistant on this page. I run in your browser. I can answer questions about the page, and I click, type or scroll when you ask me to.";
    case "bye":
      return "Goodbye.";
    case "ack":
      return "Okay. Tell me what you would like me to do.";
  }
}

const ACTION_VERB = new RegExp(
  "\\b(?:" +
    [
      "click", "tap", "press", "hit", "push", "open", "close", "go", "goto", "navigate", "visit", "take", "bring", "show",
      "scroll", "jump", "move", "type", "enter", "write", "fill", "search", "find", "look", "add", "put", "remove", "delete",
      "clear", "buy", "purchase", "order", "pay", "checkout", "book", "select", "choose", "pick", "check", "uncheck", "tick",
      "toggle", "switch", "turn", "enable", "disable", "play", "pause", "start", "stop", "run", "launch", "submit", "send",
      "save", "download", "upload", "expand", "collapse", "filter", "sort", "apply", "set", "change", "create", "make", "sign",
      "log", "login", "logout", "subscribe", "follow", "share", "copy", "paste", "tour", "explore", "guide", "highlight",
      "zoom", "refresh", "reload", "back", "forward", "continue", "next", "accept", "decline", "dismiss",
    ].join("|") +
    ")\\b",
);

/** True only if the message holds an action verb. "Ah, hello." has none, so it can never become a click. */
export function hasActionRequest(text: string): boolean {
  const t = stripFillers(text);
  if (!t) return false;
  return ACTION_VERB.test(t);
}

const THIRD_PRESENT: Record<string, string> = { is: "are", has: "have", does: "do", was: "were" };

/** Turns "the user" into "you" in a reply. Keeps the rest of the sentence. */
export function secondPerson(text: string): string {
  return text
    .replace(/\bthe user'?s\b/gi, (m) => (m[0] === "T" ? "Your" : "your"))
    .replace(/\bthe user\s+(is|has|does|was)\b/gi, (m, v: string) => {
      const out = `you ${THIRD_PRESENT[v.toLowerCase()]}`;
      return m[0] === "T" ? out[0].toUpperCase() + out.slice(1) : out;
    })
    .replace(/\bthe user\s+([a-z]{3,}?)s\b/gi, (m, v: string) => {
      const out = `you ${v}`;
      return m[0] === "T" ? out[0].toUpperCase() + out.slice(1) : out;
    })
    .replace(/\bthe user\b/gi, (m) => (m[0] === "T" ? "You" : "you"));
}
