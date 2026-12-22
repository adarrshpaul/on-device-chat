// The frozen shopping requests and offer lists must stay right. Usage: node --experimental-strip-types tests/test_shop_requests.mjs
import assert from "node:assert/strict"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import { pickShopOffers } from "../src/lib/shop/shopOffers.ts";
const out = execFileSync(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("../../benchmarks/shopping/run.mjs", import.meta.url))], { encoding: "utf8" });
assert.match(out, /38\/38 requests, false starts 0, wrong countries 0, offer lists 7\/7/, out);
const o = (shop, price, shipping) => ({ title: "Adidas Samba OG", price, shipping, currency: "GBP", shop, domain: `${shop}.com`, url: "", condition: "new", rating: null, reviews: 0, option: "" });
const p = pickShopOffers({ q: "Adidas Samba OG", country: "GB", cond: "new", color: null, max: null, min: null, rank: "price" }, [o("far", 56, 36), o("near", 65, 0), o("unknown", 70, null)]);
assert.deepEqual(p.good.map((x) => x.shop), ["near", "unknown", "far"]); // Seen live on 2026-12-22: three fakes and two real offers.
const sony = (shop, price) => ({ ...o(shop, price, 0), title: "Sony WH-1000XM5 Headphones", currency: "INR" });
const f = pickShopOffers({ q: "Sony WH-1000XM5", country: "IN", cond: "new", color: null, max: null, min: null, rank: "price" }, [sony("a", 500), sony("b", 900), sony("c", 1799), sony("d", 18990), sony("e", 21990)]);
assert.deepEqual(f.good.map((x) => x.shop), ["d", "e"]); assert.equal(f.suspicious.length, 3);
console.log("38/38 shopping requests, 7/7 offer lists, shipping counts");
