/** Price comparison in the chat: understand, ask once for permission, search the catalogue, check the offers, reply with links. */
import { catalogReachable, searchCatalog } from "./catalog";
import { COUNTRIES, homeCountry, money, shopLine, shopTurn, type ShopState } from "./shopAsk";
import { pickShopOffers, type ShopOffer } from "./shopOffers";
declare const chrome: any; // only in the extension
const OK_KEY = "eo_shop_catalog_ok", KEEP = 15 * 60_000;
let prev: { state: ShopState; at: number } | null = null, waiting: ShopState | null = null, list: { rows: ShopOffer[]; at: number } | null = null;
const area = () => { try { return typeof chrome !== "undefined" ? chrome.storage?.local ?? null : null; } catch { return null; } };
async function allowed(): Promise<boolean> { try { const a = area(); return a ? !!(await a.get(OK_KEY))[OK_KEY] : localStorage.getItem(OK_KEY) === "1"; } catch { return false; } }
async function allow() { try { const a = area(); if (a) await a.set({ [OK_KEY]: true }); else localStorage.setItem(OK_KEY, "1"); } catch { /* asks again next time */ } }
const airGapped = () => { try { return (window as any).EO_AIRGAP === true || localStorage.getItem("eo_airgap_mode") === "true"; } catch { return false; } };

export function shopReply(s: ShopState, offers: ShopOffer[], sizeChecked: boolean): { text: string; rows: ShopOffer[] } {
  const p = pickShopOffers(s, offers), cur = COUNTRIES[s.country!].currency, head = `**${shopLine(s)}**`;
  const count = (w: string) => p.dropped.filter((d) => d.why === w).length;
  const left = [[count("other product"), "other products or accessories"], [count("other currency"), "not priced in " + cur], [count("price"), "outside your price limits"], [count("condition"), s.cond === "new" ? "not new" : "not second-hand"]].filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(", ");
  const odd = p.suspicious.length ? `\n\n**Be careful:** I left out ${p.suspicious.length} offer${p.suspicious.length > 1 ? "s" : ""} that look${p.suspicious.length > 1 ? "" : "s"} wrong, such as ${money(Math.min(...p.suspicious.map((o) => o.price)), cur)} from ${p.suspicious.reduce((a, b) => (b.price < a.price ? b : a)).shop}. A price far below the rest can be a monthly payment, another item or a fake.` : "";
  const foot = `\n\n*Read ${offers.length} offers from Shopify's catalogue${left ? `. Left out: ${left}` : ""}. It does not list every shop, so a lower price may exist elsewhere.*`;
  if (!p.good.length) return { text: `${head}\n\nI found no offer that I can stand behind.${odd}${foot}`, rows: [] };
  const rows: ShopOffer[] = []; for (const o of p.good) if (rows.length < 5 && rows.filter((r) => r.domain === o.domain).length < 2 && !rows.some((r) => r.domain === o.domain && r.title === o.title)) rows.push(o);
  const lines = rows.map((o, i) => `${i + 1}. **${money(o.price, cur)}** at ${o.shop}: [${o.title.slice(0, 90)}](${o.url})${o.shipping === null ? ", shipping not shown" : o.shipping === 0 ? ", free shipping" : `, shipping ${money(o.shipping, cur)}`}${o.rating !== null && o.reviews ? `, rated ${o.rating} (${o.reviews})` : ""}${s.size && sizeChecked && o.option ? `, ${o.option}` : ""}`);
  const first = p.loose ? "These are close matches, not one product, so compare them yourself:" : s.rank === "rating" ? "Best rated first:" : "Lowest price first, with shipping where the shop shows it:";
  const size = s.size && !sizeChecked ? `\n\nI could not check size ${s.size}. Please check it on the shop's page.` : "";
  return { text: `${head}\n\n${first}\n\n${lines.join("\n")}${size}${odd}\n\nPrices can change. Check the shop and the final total before you pay.${foot}`, rows };
}
async function search(s: ShopState, say: (t: string) => void): Promise<string> {
  prev = { state: s, at: Date.now() };
  say(`**${shopLine(s)}**\n\nAsking Shopify's catalogue…`);
  try {
    const { offers, sizeChecked } = await searchCatalog(s); const r = shopReply(s, offers, sizeChecked);
    list = { rows: r.rows, at: Date.now() }; return r.text;
  } catch (e) { return `**${shopLine(s)}**\n\nI could not get prices: ${e instanceof Error && /catalogue/.test(e.message) ? e.message : "I could not read the catalogue's answer"}. Please try again in a moment.`; }
}
/** Null when the message is not about shopping. */
export async function handleShop(text: string, say: (t: string) => void): Promise<string | null> {
  if (waiting) {
    const s = waiting; waiting = null;
    if (/^\W*(?:yes|yeah|yep|ok(?:ay)?|sure|go ahead|allow|haan)\b/i.test(text)) { await allow(); return search(s, say); }
    if (/^\W*(?:no|nope|don'?t|stop|cancel)\b/i.test(text)) { prev = null; return "Okay, I sent nothing."; }
  }
  const pick = list && Date.now() - list.at < KEEP && text.match(/^\W*(?:please )?(?:open|show(?: me)?|buy|get|go to|visit) (?:the )?(first|second|third|fourth|fifth|cheapest|[1-5](?:st|nd|rd|th)?)\b(?: (?:one|offer|shop|store|link))?\W*$/i);
  if (pick) {
    const k = { first: 0, cheapest: 0, second: 1, third: 2, fourth: 3, fifth: 4 }[pick[1].toLowerCase()] ?? parseInt(pick[1], 10) - 1; const o = list!.rows[k];
    if (!o) return `My last list has ${list!.rows.length} offers.`;
    const ext = !!area();
    if (ext) chrome.runtime.sendMessage({ target: "background", type: "TAB_OPERATION", action: "openTab", url: o.url }, () => void chrome.runtime.lastError);
    return `${ext ? "Opening" : "Here is the link to"} [${o.title.slice(0, 90)}](${o.url}) at ${o.shop}. You choose the options, sign in and pay there yourself.`;
  }
  const fresh = prev && Date.now() - prev.at < KEEP ? prev.state : null;
  const t = shopTurn(fresh, text, homeCountry(Intl.DateTimeFormat().resolvedOptions().timeZone));
  if (t.kind === "none") return null;
  if (t.kind === "cancel") { prev = null; list = null; return "Okay, I dropped that search."; }
  if (t.kind === "ask") { prev = { state: t.state, at: Date.now() }; return t.text; }
  if (!catalogReachable()) { prev = null; return "I can compare prices across shops only with our browser extension. The chat on this website can't reach the product catalogue."; }
  if (airGapped()) return "Price comparison needs the internet, and offline-only mode is on. I sent nothing.";
  if (!(await allowed())) { waiting = t.state; prev = null; return `**${t.text}**\n\nTo compare prices, I send these product words, your country and your limits to Shopify's catalogue. I send nothing else from this page. Is that okay? I'll remember a yes.`; }
  return search(t.state, say);
}
