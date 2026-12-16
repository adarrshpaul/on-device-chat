// Voice loop: short spoken line while a task runs, one result line, and a spoken yes/no. Real VoiceConversationManager
// code in Chromium; only speechSynthesis is replaced (each utterance "speaks" for 120 ms) and startListening() is
// replaced by a log line (no microphone here). Checks:
//   1 acknowledge() speaks at once, and the final speak() starts only after it ended (no cut-off)
//   2 acknowledge() does not resume listening; the final speak() does
//   3 askSpoken(): the next transcript is the answer and is NOT sent as a new request
//   4 without a question, a transcript goes to onUserSpoke as before
//   5 askSpoken() gives null on timeout and on cancelQuestion(), and the next transcript is a request again
//   6 the loop state is "thinking" after an answer is taken (the microphone stays off while the task runs)
//   7 voiceTimeline() reports the stage marks from the last speech-end
//   8 Natural voice on but not loaded: acknowledge() stays silent (one voice per turn); with it off the browser voice speaks
// Usage: node test_voice_ack_flow.mjs [base=http://127.0.0.1:5288]   (Vite dev server of frontend/ must run there)
import { chromium } from "playwright";
const base = process.argv[2] || "http://127.0.0.1:5288";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));
await page.goto(base + "/", { waitUntil: "load" });

const r = await page.evaluate(async () => {
  const mod = await import("/src/lib/voiceConversation.ts");
  const m = mod.voiceConversationManager;
  const log = [];
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const ss = window.speechSynthesis;
  const realSpeak = ss.speak.bind(ss);
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      speak(u) { log.push({ ev: "speak", text: u.text, t: at() }); setTimeout(() => { u.onstart?.({}); }, 5); setTimeout(() => { log.push({ ev: "end", text: u.text, t: at() }); u.onend?.({}); }, 125); },
      cancel() { log.push({ ev: "cancel", t: at() }); },
      getVoices: () => [], addEventListener() {}, removeEventListener() {},
    },
  });
  void realSpeak;
  const spoke = [];
  m.updateConfig({ onUserSpoke: async (q) => { spoke.push(q); return undefined; }, onStateChange: () => {} });
  m.isLoopActive = true;
  m.startListening = () => log.push({ ev: "startListening", t: at() });
  m.state = "thinking";

  // 1 + 2
  m.acknowledge("Okay, I'll search for keyboard.");
  await new Promise((ok) => setTimeout(ok, 30));
  const finalDone = m.speak("Added the keyboard to the cart.");
  await finalDone;
  await new Promise((ok) => setTimeout(ok, 400)); // the 300 ms hand-back to listening
  const first = log.filter((e) => e.ev === "speak" || e.ev === "end" || e.ev === "cancel" || e.ev === "startListening");

  // 3 + 6
  log.length = 0; m.state = "thinking";
  const ask = m.askSpoken("Say yes or no.", 3000);
  await new Promise((ok) => setTimeout(ok, 200));
  m.state = "listening";
  await m.handleAutoSend("yes");
  const answer = await ask;
  const stateAfterAnswer = m.getState();
  const spokeAfterAnswer = [...spoke];

  // 4
  await m.handleAutoSend("open the blog");
  const spokeAfterPlain = [...spoke];

  // 5
  const timedOut = await m.askSpoken("Say yes or no.", 150);
  const q2 = m.askSpoken("Again?", 3000);
  await new Promise((ok) => setTimeout(ok, 200));
  m.cancelQuestion();
  const cancelled = await q2;
  await m.handleAutoSend("go to pricing");
  const spokeEnd = [...spoke];

  // 7
  performance.mark("voice:speech-end");
  await new Promise((ok) => setTimeout(ok, 20));
  performance.mark("voice:transcribed");
  const timeline = mod.voiceTimeline();
  // 8
  log.length = 0;
  m.acknowledge("Okay, I'll open the blog.");
  const withNaturalOff = log.filter((e) => e.ev === "speak").length;
  localStorage.setItem("eo_perm:model:kitten-tts", JSON.stringify({ decision: "always", at: Date.now() }));
  log.length = 0;
  m.acknowledge("Okay, I'll open the blog.");
  await new Promise((ok) => setTimeout(ok, 50));
  const withNaturalOnNotLoaded = log.filter((e) => e.ev === "speak").length;
  localStorage.removeItem("eo_perm:model:kitten-tts");
  m.isLoopActive = false;
  return { withNaturalOff, withNaturalOnNotLoaded, first, answer, stateAfterAnswer, spokeAfterAnswer, spokeAfterPlain, timedOut, cancelled, spokeEnd, timeline };
});

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
const sp = r.first.filter((e) => e.ev === "speak");
const en = r.first.filter((e) => e.ev === "end");
check("1a two utterances spoken, ack first", sp.length === 2 && /search for keyboard/.test(sp[0].text) && /Added the keyboard/.test(sp[1].text), JSON.stringify(sp));
check("1b final starts after the ack ended", sp.length === 2 && en.length >= 1 && sp[1].t >= en[0].t, JSON.stringify(r.first));
check("1c the ack was not cancelled", !r.first.some((e) => e.ev === "cancel"), JSON.stringify(r.first));
const ls = r.first.filter((e) => e.ev === "startListening");
check("2 listening resumed once, after the final line ended", ls.length === 1 && en.length === 2 && ls[0].t >= en[1].t, JSON.stringify(r.first));
check("3a the answer is returned", r.answer === "yes", String(r.answer));
check("3b the answer was not sent as a request", r.spokeAfterAnswer.length === 0, JSON.stringify(r.spokeAfterAnswer));
check("6 state is thinking after the answer", r.stateAfterAnswer === "thinking", r.stateAfterAnswer);
check("4 a plain transcript is a request", JSON.stringify(r.spokeAfterPlain) === JSON.stringify(["open the blog"]), JSON.stringify(r.spokeAfterPlain));
check("5a timeout gives null", r.timedOut === null, String(r.timedOut));
check("5b cancelQuestion gives null", r.cancelled === null, String(r.cancelled));
check("5c after cancel the next transcript is a request", JSON.stringify(r.spokeEnd) === JSON.stringify(["open the blog", "go to pricing"]), JSON.stringify(r.spokeEnd));
const names = r.timeline.map((x) => x.name);
check("7 timeline has speech-end then transcribed, in order, with ms", names[0] === "voice:speech-end" && names.includes("voice:transcribed") && r.timeline.at(-1).ms >= 15, JSON.stringify(r.timeline));
check("8a Natural voice off: the browser voice speaks the ack", r.withNaturalOff === 1, String(r.withNaturalOff));
check("8b Natural voice on but not loaded: the ack is silent", r.withNaturalOnNotLoaded === 0, String(r.withNaturalOnNotLoaded));
console.log(`\n${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
