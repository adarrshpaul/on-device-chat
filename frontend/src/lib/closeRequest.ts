/**
 * "Stop listening", "I don't need you", "close this chat": requests to the assistant about itself. Pure functions, no browser APIs.
 *
 * The WHOLE message must be such a request. "Stop listening to this podcast", "close the popup" and "I don't need you to add a case"
 * are about the page or a task, so they stay normal messages.
 *
 * - "mic": the user wants the microphone off. It goes off at once, then the chat asks if it should close.
 * - "close": the user is finished with the assistant. The chat asks first, and the answer can be spoken.
 */
export type CloseRequest = "mic" | "close";

const MIC: RegExp[] = [
  /^(?:stop|quit) (?:listening|hearing|recording)(?: (?:to )?(?:me|us|this conversation|my voice))?$/,
  /^(?:you can|you may|you should|can you|could you|will you|would you|i (?:want|need|would like|'d like) you to) stop (?:listening|recording)(?: (?:to )?(?:me|us))?$/,
  /^(?:don'?t|do not) (?:listen|record)(?: (?:to )?(?:me|us))?$/,
  /^(?:(?:can|could|will|would) you )?(?:turn|switch|shut) (?:off )?(?:the |my |your )?(?:mic|mike|microphone|voice mode|listening)(?: off)?$/,
  /^(?:mute|disable|close|stop) (?:the |my |your )?(?:mic|mike|microphone|voice mode)$/,
  /^(?:mic|mike|microphone|voice mode) off$/,
];

const SELF = "(?:chat|chat ?bot|chat ?box|chat window|assistant|edge ?operator)";
const CLOSE: RegExp[] = [
  /^i (?:don'?t|do not|no longer|won'?t|will not) need (?:you|your help|your assistance|this chat|the chat|this assistant|the assistant)$/,
  /^i (?:don'?t|do not) (?:want|wanna|want to) (?:you|talk|talk to you|chat|speak to you|speak with you|talk with you)$/,
  /^(?:you are|you'?re) (?:no longer needed|not needed|dismissed)$/,
  /^(?:you can|you may) (?:go|leave|close|shut down|turn off|go away)$/,
  /^(?:go away|leave me alone|leave me|shut down|shut yourself down|turn (?:yourself |your self )?off|turn off yourself|switch (?:yourself )?off|close yourself|exit chat)$/,
  new RegExp(`^(?:(?:can|could|will|would) you )?(?:close|exit|quit|end|hide|dismiss|leave|shut|shut down|turn off|switch off) (?:the |this |my |your )?${SELF}$`),
  /^(?:bye|bye bye|goodbye|good bye|good ?night|see you|see you later|talk to you later|that'?s all|that is all|i'?m done|i am done|we'?re done|we are done)$/,
];

/** Words before or after the request that do not change it: "assistant, please … now, thanks". */
const BEFORE = /^(?:(?:ah+|oh+|um+|uh+|well|so|ok|okay|alright|all right|yeah|yes|no|hey|hi|please|now|just|thanks|thank you|assistant|edge ?operator) )+/;
const AFTER = /(?: (?:please|now|right now|for now|any ?more|any longer|today|then|thanks|thank you|assistant|edge ?operator|ok|okay|bye|goodbye))+$/;

const plain = (text: string): string =>
  text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\bdo n'?t\b/g, "don't").replace(/\s+/g, " ").trim();

export function closeRequest(text: string): CloseRequest | null {
  const all = plain(text);
  if (!all || all.split(" ").length > 14) return null;
  // The trimmed form can be empty: "okay, bye" is only such words.
  for (const t of [all, all.replace(BEFORE, ""), all.replace(AFTER, ""), all.replace(BEFORE, "").replace(AFTER, "")]) {
    if (MIC.some((r) => r.test(t))) return "mic";
    if (CLOSE.some((r) => r.test(t))) return "close";
  }
  return null;
}

/** The answer to "Do you want to close this chat?". "Stop listening" or "yes, close it" is a yes here. "other" is a new message. */
export function closeAnswer(text: string): "yes" | "no" | "other" {
  const t = plain(text);
  if (/^(?:no|nope|nah|not now|not yet|wait|cancel|stay|never ?mind|don'?t|do not)(?: (?:thanks|thank you|please|wait|stay|stay open|stay here|keep it|keep it open|(?:don'?t|do not)(?: close(?: it| the chat| this chat)?)?|close(?: it| the chat| this chat)?|not yet|not now))*$/.test(t)) return "no";
  if (/^(?:please )?(?:keep (?:it|the chat|this chat) open|stay(?: open| here)?|leave it open)(?: please)?$/.test(t)) return "no";
  if (closeRequest(text)) return "yes";
  if (/^(?:(?:yes|yeah|yep|yup|sure|ok|okay|alright|please|do it|go ahead|of course|close|close it|stop|exit|confirm|please do|bye|goodbye|thanks|thank you)(?: |$))+$/.test(t)) return "yes";
  return "other";
}
