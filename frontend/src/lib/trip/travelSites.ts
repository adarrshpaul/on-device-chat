/**
 * What each travel site says about agents, and official links to its flight results.
 * This is a rules list, not a set of page selectors: the agent reads every page by its live content.
 * "unknown": the agent works there only when the user opened the page and asks for it.
 */
import type { Trip } from "./tripAsk.ts";
export interface TravelSite { host: string; name: string; agents: "allowed" | "refused"; why: string; source: string; checked: string; flightLink?: (t: Trip) => string }
const dmy = (iso: string) => iso.split("-").reverse().join("");
export const TRAVEL_SITES: TravelSite[] = [
  {
    host: "ixigo.com", name: "ixigo", agents: "allowed", why: "its llms.txt lets agents search, and book with the user's approval", source: "https://www.ixigo.com/llms.txt", checked: "2026-12-22",
    flightLink: (t) => `https://www.ixigo.com/search/result/flight?${new URLSearchParams({ from: t.frm!, to: t.to!, date: dmy(t.depart!), ...(t.ret ? { returnDate: dmy(t.ret) } : {}), adults: String(t.adults), children: String(t.children), infants: String(t.infants), class: { economy: "e", premium_economy: "w", business: "b" }[t.cabin] })}`,
  },
  { host: "kayak.com", name: "KAYAK", agents: "refused", why: "its robots.txt closes flight results to agents", source: "https://www.kayak.com/robots.txt", checked: "2026-12-22" },
  { host: "kayak.co.uk", name: "KAYAK", agents: "refused", why: "its robots.txt closes flight results to agents", source: "https://www.kayak.co.uk/robots.txt", checked: "2026-12-22" },
  { host: "cleartrip.com", name: "Cleartrip", agents: "refused", why: "its robots.txt closes flight results to agents", source: "https://www.cleartrip.com/robots.txt", checked: "2026-12-22" },
  { host: "skyscanner.co.in", name: "Skyscanner", agents: "refused", why: "its robots.txt closes flight results to agents", source: "https://www.skyscanner.co.in/robots.txt", checked: "2026-12-22" },
];
export const siteOf = (host: string): TravelSite | undefined => TRAVEL_SITES.find((s) => host === s.host || host.endsWith(`.${s.host}`));
export const defaultSite = (): TravelSite => TRAVEL_SITES.find((s) => s.agents === "allowed" && s.flightLink)!;
