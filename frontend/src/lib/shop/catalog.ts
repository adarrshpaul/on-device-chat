/**
 * Shopify's public Global Catalog (a UCP server over MCP, no key). It sends the product words, the country and the limits. Nothing about the page or the user.
 * The profile is the example that Shopify hosts for developers. Host our own before a public release.
 */
import { COUNTRIES, type ShopState } from "./shopAsk.ts";
import type { ShopOffer } from "./shopOffers.ts";
const PROFILE = "https://shopify.dev/ucp/agent-profiles/examples/2026-08-25/valid-with-capabilities.json";
const digits = (c: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; } };
const plain = (s: unknown) => String(s ?? "").replace(/[[\]()*_`<>|\\#]/g, " ").replace(/\s+/g, " ").trim();
const safeUrl = (u: unknown) => { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href.replace(/[()]/g, encodeURIComponent) : ""; } catch { return ""; } };

declare const chrome: any; // only in the extension
/** A web page may not call the catalogue: its cross-origin check fails. The extension's background may. */
export const catalogReachable = () => { try { return typeof chrome !== "undefined" && !!chrome.runtime?.id; } catch { return false; } };
async function call(catalog: object): Promise<any> {
  const send = () => new Promise<any>((done) => chrome.runtime.sendMessage({ target: "background", type: "PRODUCT_CATALOG_SEARCH", args: { meta: { "ucp-agent": { profile: PROFILE } }, catalog } }, (x: unknown) => done(chrome.runtime.lastError ? null : x)));
  let r = await send();
  // 429 means too many searches at once. Wait and try one more time.
  if (/status 429/.test(r?.error ?? "")) { await new Promise((f) => setTimeout(f, 2000)); r = await send(); }
  if (!r?.ok) throw new Error(r?.error ?? "the catalogue did not answer");
  const j = r.data; if (j.error || j.result?.isError) throw new Error("the catalogue refused the search");
  return j.result.structuredContent ?? JSON.parse(j.result.content[0].text);
}
export async function searchCatalog(s: ShopState): Promise<{ offers: ShopOffer[]; sizeChecked: boolean }> {
  const cur = COUNTRIES[s.country!].currency, unit = 10 ** digits(cur);
  // The maximum is not sent. Then the reply can say that offers exist above the limit, and a fake price has real prices next to it.
  const ask = (size: boolean) => ({
    query: `${s.q}${s.gender ? ` for ${s.gender === "male" ? "men" : "women"}` : ""}`, context: { address_country: s.country, currency: cur, language: "en" },
    filters: { available: true, ships_to: { country: s.country }, condition: [s.cond], ...(size ? { attributes: [{ name: "Size", values: [s.size!.replace(/^(UK|US|EU) /, "")] }] } : {}) },
    view: "compact", sources: ["shopify", "external"], pagination: { limit: 40 },
  });
  // The catalogue gives 10 products a page, whatever limit is asked. Two pages are read.
  const read = async (c: ReturnType<typeof ask>) => {
    const one = await call(c); const cursor = one.pagination?.has_next_page ? one.pagination.cursor : null;
    const two = cursor ? await call({ ...c, pagination: { ...c.pagination, cursor } }).catch(() => null) : null;
    return { products: [...(one.products ?? []), ...(two?.products ?? [])] };
  };
  const limited = s.max !== null || s.min !== null;
  const within = (size: boolean) => ({ ...ask(size), filters: { ...ask(size).filters, price: { ...(s.max !== null ? { max: Math.round(s.max * unit) } : {}), ...(s.min !== null ? { min: Math.round(s.min * unit) } : {}) } } });
  let size = !!s.size;
  let pages = await Promise.all([read(ask(size)), ...(limited ? [read(within(size))] : [])]);
  if (size && pages.every((p) => (p.products ?? []).length < 3)) { size = false; pages = await Promise.all([read(ask(false)), ...(limited ? [read(within(false))] : [])]); }
  const seen = new Set<string>(); const offers: ShopOffer[] = [];
  for (const p of pages.flatMap((d) => d.products ?? [])) for (const v of p.variants ?? []) {
    const url = safeUrl(v.url), key = `${v.seller?.id ?? v.seller?.name}|${v.seller_product_id ?? v.id}`;
    if (!url || seen.has(key) || typeof v.price?.amount !== "number") continue; seen.add(key);
    const div = 10 ** digits(v.price.currency); const ship = v.fulfillment?.methods?.find((m: any) => m.type === "shipping")?.options?.[0]?.total;
    const rate = v.rating ?? p.rating;
    offers.push({
      title: plain(v.title || p.title), price: v.price.amount / div, currency: v.price.currency, shop: plain(v.seller?.name) || new URL(url).hostname, domain: new URL(url).hostname, url,
      condition: v.condition?.includes("new") ? "new" : v.condition?.[0] ?? "new", rating: rate?.value ?? null, reviews: rate?.count ?? 0,
      shipping: ship && ship.currency === v.price.currency ? ship.amount / div : null, option: (v.options ?? []).map((o: any) => plain(o.label)).join(" / "),
    });
  }
  return { offers, sizeChecked: size };
}
