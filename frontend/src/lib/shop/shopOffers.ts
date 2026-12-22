/**
 * Decides which offers are really the asked product, and which prices look wrong. Pure functions.
 * A catalogue search returns cases, other models, other currencies and copies of a brand's shop. None of those may be called "cheapest".
 */
import { COUNTRIES, type ShopState } from "./shopAsk.ts";
export interface ShopOffer {
  title: string; price: number; currency: string; shop: string; domain: string; url: string; condition: string;
  rating: number | null; reviews: number; shipping: number | null; option: string;
}
export type Dropped = "other product" | "other currency" | "condition" | "price";
export interface Picked { good: ShopOffer[]; suspicious: ShopOffer[]; dropped: { o: ShopOffer; why: Dropped }[]; loose: boolean }

const ACCESSORY = /^(case|cover|protector|pad|earpad|cushion|strap|band|charger|cable|filter|replacement|skin|stand|adapter|sticker|decal|holder|mount|sleeve|pouch|compatible|part|battery|refill|poster|manual|headband|hook|dock|tempered)$/;
const VARIANT = /^(pro|max|plus|ultra|mini|lite|slim|fe|se|air|absolute|detect)$/;
/** Words that say what kind of thing it is. A title often leaves them out. */
const KIND = /^(headphone|earphone|earbud|phone|smartphone|laptop|tablet|console|shoe|sneaker|trainer|jean|watch|camera|vacuum|cleaner|set|wireless|bluetooth|reader)$/;
const STOP = /^(for|the|a|an|and|of|with|in|to|by|inch)$/;
const words = (s: string) => s.toLowerCase().replace(/['’]/g, "").replace(/(\w)-(?=\w)/g, "$1").match(/[\p{L}\d]+(?:\.\d+)?/gu)?.map((w) => (/\d/.test(w) || w.length < 4 || /ss$/.test(w) ? w : w.replace(/s$/, ""))) ?? [];

export function sameProduct(q: string, title: string, color: string | null): boolean {
  const ask = words(q).filter((w) => !STOP.test(w) && w !== color), t = words(title), joined = t.join("");
  const has = (w: string) => t.includes(w) || (w.length >= 5 && joined.includes(w));
  // "Case for X" is an accessory. "X with case" is not.
  const main = words(title.replace(/\b(?:with|includes?|including|\+|&)\b.*$/i, ""));
  if (main.some((w) => ACCESSORY.test(w) && !ask.includes(w))) return false;
  const code = ask.filter((w) => /\d/.test(w));
  if (code.some((w) => !has(w))) return false;
  if (code.length && main.some((w) => VARIANT.test(w) && !ask.includes(w))) return false;
  const rest = ask.filter((w) => !/\d/.test(w));
  if (code.some((w) => w.length >= 5)) return rest.filter((w) => ACCESSORY.test(w) || VARIANT.test(w)).every(has);
  const need = rest.filter((w) => !KIND.test(w) || rest.length + code.length < 3);
  // With three or more words, the first is often a brand that the title leaves out ("Samba OG").
  return need.every((w, i) => has(w) || (i === 0 && need.length >= 3 && !code.length));
}
/** Item price plus shipping. Unknown shipping counts as 0, and the reply says "shipping not shown". */
export const total = (o: ShopOffer) => o.price + (o.shipping ?? 0);
export function pickShopOffers(s: Pick<ShopState, "q" | "country" | "cond" | "color" | "max" | "min" | "rank">, rows: ShopOffer[]): Picked {
  const cur = COUNTRIES[s.country!].currency; const dropped: Picked["dropped"] = [];
  const keep = (list: ShopOffer[], why: Dropped, ok: (o: ShopOffer) => boolean) => list.filter((o) => ok(o) || (dropped.push({ o, why }), false));
  const base = keep(keep(rows, "other currency", (o) => o.currency === cur), "condition", (o) => o.condition === s.cond);
  const exact = base.filter((o) => sameProduct(s.q, o.title, s.color));
  // "Beach wedding outfit" is an idea, not a product: no title repeats it. Then the catalogue's own matches count, and the reply says so.
  const idea = !/\d/.test(s.q) && words(s.q).filter((w) => !STOP.test(w)).length >= 3;
  const loose = exact.length === 0 && idea && base.length >= 3;
  let same = loose ? base : exact;
  if (!loose) for (const o of base) if (!exact.includes(o)) dropped.push({ o, why: "other product" });
  // Compare with the upper part of the prices: several copies of one fake offer must not become the normal price.
  const sorted = same.map((o) => o.price).sort((a, b) => a - b); const ref = sorted[Math.floor((sorted.length - 1) * 0.75)] ?? 0;
  const floor = sorted.length >= 3 ? ref * (/\d/.test(s.q) ? 0.45 : 0.15) : 0;
  // One model does not cost four times as much in another shop. After such a jump, and with two offers above it, the lower group is wrong.
  let jump = 0; if (/\d/.test(s.q)) for (let i = 1; i < sorted.length - 1; i++) if (sorted[i] >= 4 * sorted[i - 1]) jump = sorted[i];
  const odd = (o: ShopOffer) => o.price < Math.max(floor, jump) || /(?:^|[-.])(?:dev|clone|test|staging)[-.]|-(?:dev|clone|test|staging)\.myshopify\.com$/.test(o.domain) || /-(?:dev|clone|test)$/.test(o.shop);
  const suspicious = same.filter(odd); same = same.filter((o) => !odd(o));
  const good = keep(same, "price", (o) => (s.max === null || o.price <= s.max) && (s.min === null || o.price >= s.min));
  // One star vote says nothing: few reviews pull the rating towards 3.5.
  const score = (o: ShopOffer) => (o.rating === null ? 0 : (o.rating * o.reviews + 3.5 * 10) / (o.reviews + 10));
  good.sort((a, b) => (s.rank === "rating" ? score(b) - score(a) : 0) || total(a) - total(b));
  return { good, suspicious, dropped, loose };
}
