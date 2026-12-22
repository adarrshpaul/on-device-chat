/** Runs a trip: understands the request, opens or fills the search, reads the results, and checks the review page. */
import { isWidgetElement } from "../domUtils";
import { visible } from "../webTask/dom";
import { answerFromOffers, setStandingLimits, waitForOffers, type Offer } from "../webTask/offers";
import { offerLine } from "../webTask/offerAsk";
import { cityName } from "./places";
import { reviewReply, reviewTrip, showsDate, showsPlace } from "./reviewText";
import { defaultSite, siteOf } from "./travelSites";
import { localToday, longDate } from "./tripDates";
import { otherTravel, tripLine, tripTurn, type Trip } from "./tripAsk";
import { fillFlightForm, hasFlightForm } from "./tripForm";
import { clearTrip, loadTrip, saveTrip, type TripTask } from "./tripStore";

declare const chrome: any; // only in the extension
export type Say = (text: string) => void;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MIN = 60_000;
const inExtension = () => { try { return typeof chrome !== "undefined" && !!chrome.runtime?.id && typeof chrome.runtime.sendMessage === "function"; } catch { return false; } };
/** The page's own text, without our widget. */
export const pageText = () => [...document.body.children].filter((c) => !isWidgetElement(c) && !c.querySelector("[data-eo-widget],[data-g4-widget]")).map((c) => (c as HTMLElement).innerText || "").join("\n");
const sameSearch = (a: string, b: string) => { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname === y.pathname && [...y.searchParams].every(([k, v]) => x.searchParams.get(k) === v); };

function openPage(url: string) {
  const other = siteOf(new URL(url).hostname) !== siteOf(location.hostname);
  setTimeout(() => {
    if (other && inExtension()) chrome.runtime.sendMessage({ target: "background", type: "TAB_OPERATION", action: "openTab", url }, () => void chrome.runtime.lastError);
    else location.assign(url);
  }, 700);
}

/** Reads the results of this trip and names the best three. */
async function report(t: Trip, say: Say): Promise<string> {
  const head = `**${tripLine(t)}**`;
  say(`${head}\n\nWaiting for the flights to load…`);
  if (!(await waitForOffers())) return `${head}\n\nNo flight list appeared on this page. If the site shows a check that you are a person, please do that yourself, then say "continue my trip".`;
  const text = `${pageText()}\n${[...document.querySelectorAll("input")].filter(visible).map((i) => i.value).join("\n")}`;
  const off = [[t.frm!, showsPlace(text, t.frm!)], [t.to!, showsPlace(text, t.to!)]].filter(([, s]) => s === "no").map(([c]) => cityName(c)).concat(showsDate(text, t.depart!) ? [] : [longDate(t.depart!)]);
  if (off.length) return `${head}\n\nI stopped. This page has a flight list, but I can't see ${off.join(" or ")} on it, so it may be another search.`;
  setStandingLimits(t.limits, [t.frm!, t.to!]);
  if (t.ret) return `${head}\n\nThe results are open. Return trips need one flight each way, and I can't compare those pairs yet. Please pick both flights on the page. Then say "check my trip".`;
  const rank = { price: "cheapest", priciest: "most expensive", duration: "fastest", rating: "best rated", earliest: "earliest", latest: "latest" }[t.rank ?? "price"];
  const list = await answerFromOffers(`Which are the ${rank === "latest" ? "cheapest" : rank} three flights`, (n) => say(`${head}\n\nReading the flights… ${n} so far.`), { rank: t.rank ?? "price", count: 3 });
  const lim = t.limits; const limits = [lim.stops === 0 ? "non-stop" : lim.stops ? `${lim.stops} stop` : "", lim.maxPrice ? `up to ${lim.maxPrice}` : "", lim.after !== null ? `after ${Math.floor(lim.after / 60)}:${String(lim.after % 60).padStart(2, "0")}` : "", lim.before !== null ? `before ${Math.floor(lim.before / 60)}:${String(lim.before % 60).padStart(2, "0")}` : ""].filter(Boolean).join(", ");
  return `${head}${limits ? `\n\nOnly ${limits}.` : ""}\n\n${/^(None|The )/.test(list) ? "" : `The ${rank}:\n\n`}${list}${/^None/.test(list) ? "" : `\n\nSay "book the first one", or ask me to compare.`}`;
}

async function launch(state: TripTask["state"], say: Say): Promise<string> {
  const t = state.trip; const head = `**${tripLine(t)}**`;
  const here = siteOf(location.hostname);
  if (!here?.flightLink && here?.agents !== "refused" && hasFlightForm()) {
    await saveTrip({ state, step: "opening", host: location.hostname });
    const bad = await fillFlightForm(t, (s) => say(`${head}\n\nFilling in the search on this page: ${s}…`));
    if (bad) return `${head}\n\nI did not search: ${bad}.`;
    const out = await report(t, say);
    await saveTrip({ state, step: "results", host: location.hostname, url: location.href });
    return `${out}\n\n*I don't have this site's rules for agents on file. You opened it, so I used its own search form.*`;
  }
  const site = here?.flightLink ? here : defaultSite();
  const url = site.flightLink!(t);
  const why = here?.agents === "refused" ? `I can't search ${here.name}: ${here.why}. ` : "";
  if (!inExtension() && siteOf(location.hostname) !== site) return `${head}\n\n${why}The chat on this website can't read other sites. [Open these flights on ${site.name}](${url}). With our browser extension I can read and compare them for you.`;
  await saveTrip({ state, step: "opening", url, host: site.host });
  if (location.href.startsWith("http") && siteOf(location.hostname) === site && sameSearch(location.href, url)) return report(t, say);
  openPage(url);
  return `${head}\n\n${why}Opening the flights on ${site.name}…`;
}

/** Handles a message about a trip. Null when it is about something else. */
export async function handleTrip(text: string, say: Say): Promise<string | null> {
  const task = await loadTrip();
  if (task && /^\W*(?:continue|resume|reopen|go back to)\b.*\b(?:trip|flights?|search)\b/i.test(text)) return continueTrip(task, say);
  if (task && /\b(?:check|verify|review)\b.*\b(?:trip|booking|flight|fare)\b/i.test(text) && text.length < 60) return checkReview(task);
  const age = task ? Date.now() - task.ts : Infinity;
  const live = task && age < (task.state.ask ? 10 * MIN : 24 * 60 * MIN) ? task : null;
  const turn = tripTurn(live ? structuredClone(live.state) : null, text, localToday());
  if (turn.kind === "none") { const other = otherTravel(text); return other ? `I can search flights so far. I can't search ${other === "bus" ? "buses" : `${other}s`} yet.` : null; }
  if (turn.kind === "cancel") { await clearTrip(); setStandingLimits(null); return "Okay, I dropped that trip."; }
  if (turn.kind === "ask") { await saveTrip({ state: turn.state, step: "asking" }); return turn.text; }
  return launch(turn.state, say);
}
async function continueTrip(task: TripTask, say: Say): Promise<string> {
  if (task.state.ask || !task.state.trip.depart) { const t = tripTurn(task.state, "", localToday()); return t.kind === "ask" ? t.text : "Tell me where you want to fly, and when."; }
  if (task.state.trip.depart < localToday()) { await clearTrip(); return `${longDate(task.state.trip.depart)} is in the past, so I dropped that trip.`; }
  if (task.host && location.hostname.endsWith(task.host) && task.url && sameSearch(location.href, task.url)) return report(task.state.trip, say);
  return launch(task.state, say);
}

/** After a page load. Returns null when this page has nothing to do with the trip. */
export async function resumeTrip(open: () => void, say: Say): Promise<string | null> {
  const task = await loadTrip();
  if (!task || !task.host || !(location.hostname === task.host || location.hostname.endsWith(`.${task.host}`)) || window !== window.top) return null;
  const recent = Date.now() - task.ts < 3 * MIN;
  if (task.step === "chosen" && recent && !(task.url && sameSearch(location.href, task.url))) { open(); return checkReview(task); }
  if (task.url && sameSearch(location.href, task.url)) {
    setStandingLimits(task.state.trip.limits, [task.state.trip.frm!, task.state.trip.to!]);
    if (task.step !== "opening" || !recent) return null; // The user came back or reloaded: do not talk first.
    open();
    const out = await report(task.state.trip, say);
    await saveTrip({ ...task, step: "results" });
    return out;
  }
  return null;
}

/** The user said yes to one flight. Remember it, so that the next page can be compared with it. */
export async function choseFlight(o: Offer): Promise<boolean> {
  const task = await loadTrip();
  if (!task || (task.step !== "results" && task.step !== "chosen" && task.step !== "review") || !task.host || !location.hostname.endsWith(task.host)) return false;
  await saveTrip({ ...task, step: "chosen", chosen: { line: offerLine(o), title: o.title, price: o.price, depart: o.depart, arrive: o.arrive } });
  return true;
}

/** Paid extras that the page has already ticked. A coupon or discount is not an extra. */
function tickedExtras(): string[] {
  const out: string[] = [];
  for (const i of document.querySelectorAll<HTMLInputElement>("input[type=checkbox]:checked, input[type=radio]:checked")) {
    if (isWidgetElement(i)) continue;
    let e: HTMLElement | null = i.closest("label") ?? i.parentElement;
    for (let up = 0; e && up < 4 && !(e.innerText || "").trim(); up++) e = e.parentElement;
    const t = (e?.innerText || "").replace(/\s+/g, " ").trim();
    if (/insur|protect|assur|donat|charity|priority|seat|meal|baggage|lounge|cancell|subscri|member/i.test(t) && /[$€£₹]\s?\d/.test(t) && !/\b(off|discount|coupon|don.t want|no thanks)\b/i.test(t)) out.push(t.slice(0, 90));
  }
  return out;
}
export async function checkReview(task?: TripTask | null): Promise<string> {
  const t = task ?? (await loadTrip());
  if (!t) return "I have no trip to check. Tell me where you want to fly, and when.";
  // The page draws its parts one after another. Wait for a total, then until the text stands still.
  let last = "", still = 0;
  for (const t0 = Date.now(); Date.now() - t0 < 12000 && still < 3; await sleep(700)) { const now = pageText(); still = now === last && /\btotal\b/i.test(now) ? still + 1 : 0; last = now; }
  // No total: the site asks for one more choice first (a fare type), or this is not the review page. Do not judge half a page.
  if (!/\btotal\b/i.test(last)) { await saveTrip({ ...t, step: "chosen" }); return "The site wants one more choice from you before the final price, for example a fare type. Please pick it yourself, because it changes the price and the refund. Then say \"check my trip\"."; }
  const r = reviewTrip(last, t.state.trip, t.chosen, tickedExtras());
  await saveTrip({ ...t, step: "review" });
  return reviewReply(r);
}
