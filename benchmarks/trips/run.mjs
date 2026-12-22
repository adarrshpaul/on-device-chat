// Runs cases.json. Usage: node --experimental-strip-types run.mjs [-v]
import fs from "node:fs"; import { tripTurn } from "../../frontend/src/lib/trip/tripAsk.ts";
const { today, cases } = JSON.parse(fs.readFileSync(new URL("cases.json", import.meta.url), "utf8"));
let ok = 0, wrongDate = 0, wrongCity = 0, falseStart = 0;
for (const c of cases) {
  let s = null, r = { kind: "none" };
  for (const t of c.turns) { r = tripTurn(s, t, today); if (r.state) s = structuredClone(r.state); }
  const w = c.want, t = r.state?.trip ?? {}; const bad = [];
  if (w.none) { if (r.kind !== "none") { bad.push("started"); falseStart++; } }
  else {
    for (const k of ["frm", "to", "depart", "ret", "adults", "children", "infants", "cabin", "rank"]) if (k in w && t[k] !== w[k]) { bad.push(`${k}=${t[k]}`); if (/depart|ret/.test(k) && t[k]) wrongDate++; if (/frm|to/.test(k) && t[k]) wrongCity++; }
    for (const k of ["maxPrice", "stops", "after"]) if (k in w && t.limits?.[k] !== w[k]) bad.push(`${k}=${t.limits?.[k]}`);
    if (w.toAny && !w.toAny.includes(t.to)) bad.push(`to=${t.to}`);
    if ((w.ask ?? null) !== (r.state?.ask ?? null)) bad.push(`ask=${r.state?.ask}`);
    if (r.kind === "none") bad.push("none");
  }
  if (!bad.length) ok++; if (bad.length || process.argv[2]) console.log(bad.length ? "FAIL" : "ok  ", c.id, c.turns.join(" / "), "=>", bad.join(" "), "|", r.text ?? "");
}
console.log(`${ok}/${cases.length} right, wrong dates ${wrongDate}, wrong cities ${wrongCity}, false starts ${falseStart}`);
