// Usage: node --experimental-strip-types run.mjs
import fs from "node:fs"; import { shopTurn } from "../../frontend/src/lib/shop/shopAsk.ts"; import { pickShopOffers } from "../../frontend/src/lib/shop/shopOffers.ts";
const d = JSON.parse(fs.readFileSync(new URL("cases.json", import.meta.url), "utf8")); let ok = 0, starts = 0, country = 0, lists = 0;
for (const c of d.cases) {
  let prev = null, r; for (const t of c.turns) { r = shopTurn(prev, t, c.home); prev = r.state ?? null; }
  const w = c.want, s = r.state, bad = []; if (r.kind !== w.kind) bad.push(`kind ${r.kind}`);
  if (s) { const q = s.q.toLowerCase(), ws = q.split(/[\s,]+/); for (const x of w.q ?? []) if (!q.includes(x)) bad.push(`q "${s.q}" lacks ${x}`); for (const x of w.no ?? []) if (ws.includes(x)) bad.push(`q "${s.q}" has ${x}`);
    for (const k of ["country", "max", "min", "size", "color", "gender", "cond", "rank", "ask"]) if (k in w && s[k] !== w[k]) bad.push(`${k} ${s[k]}`); }
  if (w.kind === "none" && r.kind !== "none") starts++; if (w.country && s && s.country !== w.country) country++;
  if (bad.length) console.log("FAIL", c.id, JSON.stringify(c.turns), bad.join("; ")); else ok++;
}
for (const o of d.offers) { const p = pickShopOffers({ q: o.q, country: o.country, cond: "new", color: null, max: null, min: null, rank: "price" }, o.rows.map((r) => ({ url: "", shipping: null, option: "", ...r })));
  const bad = []; if ((p.good[0]?.shop ?? null) !== o.best) bad.push(`best ${p.good[0]?.shop}`); if (o.suspicious && p.suspicious.map((x) => x.shop).sort().join() !== [...o.suspicious].sort().join()) bad.push(`suspicious ${p.suspicious.map((x) => x.shop)}`);
  if (o.excluded && o.excluded.some((x) => p.good.some((g) => g.shop === x))) bad.push(`kept ${p.good.map((g) => g.shop)}`); if (bad.length) console.log("FAIL", o.id, bad.join("; ")); else lists++; }
console.log(`${ok}/${d.cases.length} requests, false starts ${starts}, wrong countries ${country}, offer lists ${lists}/${d.offers.length}`);
