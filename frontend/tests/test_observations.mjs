// Core gate for Phase 1 (observations, evidence, site page). Rules: benchmarks/memory_observations/PREREG.md.
// Real GrafeoDB engine in Node. A check that throws counts as FAIL, so this file also runs on the build before Phase 1.
// Usage: node --experimental-wasm-modules --experimental-strip-types tests/test_observations.mjs [--json out.json]
import { Database } from "@grafeo-db/wasm-lite";
import { GraphCore } from "../src/lib/memory/graphCore.ts";
import { looksSensitive } from "../src/lib/memory/sensitive.ts";
import { readFileSync, writeFileSync } from "node:fs";

let Obs = null; let obsError = "";
try { Obs = await import("../src/lib/memory/observations.ts"); } catch (e) { obsError = String(e.message || e).split("\n")[0]; }

const results = []; let pass = 0, fail = 0;
const check = (id, name, fn) => {
  let okk = false, detail = "";
  try { const r = fn(); if (r === true) okk = true; else detail = String(r); } catch (e) { detail = "threw: " + String(e.message || e).split("\n")[0]; }
  (okk ? pass++ : fail++); results.push({ id, name, ok: okk, detail });
  console.log(okk ? "  PASS" : "  FAIL", id, name, okk ? "" : "— " + detail);
};
const KEY = new Uint8Array(32).fill(3);
const DAY = 86400000; const T0 = Date.UTC(2026, 11, 10, 12); // 2026-12-10 12:00 UTC
const day = (n) => new Date(T0 + n * DAY).toISOString().slice(0, 10);
const P = "/shop/index.html", K = "reveal-menu", NOTE = "Links are behind the menu button", ID = `${P}|${K}`;
const fresh = () => new GraphCore(new Database());
const rec = (g, ok, i, ref) => g.recordLesson(P, K, NOTE, ok, T0 + i * DAY, ref);
const lesson = (g) => g.listLessons().find((l) => l.id === ID);
const text = (g) => Obs.describeLesson(lesson(g));
const allNodes = (g) => JSON.stringify(g.db.execute("MATCH (n) RETURN n"));
const snapBytes = (g) => g.db.exportSnapshotSigned(KEY).length;

check("C1", "evidence link: one outcome gives one entry with time, outcome, source and run id", () => {
  const g = fresh(); rec(g, true, 0, { source: "agent", runId: "run-1" });
  const ev = g.evidenceFor(ID);
  return (ev.length === 1 && ev[0].ts === T0 && ev[0].ok === true && ev[0].source === "agent" && ev[0].runId === "run-1" && g.listLessons().length === 1) || JSON.stringify(ev);
});

check("C2", "cap: 100 wins give 1 lesson, wins 100, at most 10 evidence entries, the newest", () => {
  const g = fresh(); for (let i = 0; i < 100; i++) rec(g, true, i, { source: "agent", runId: "run-" + i });
  const ev = g.evidenceFor(ID); const l = lesson(g);
  const newest = ev.every((e) => e.ts >= T0 + 90 * DAY) && ev.length === 10;
  return (g.listLessons().length === 1 && l.wins === 100 && ev.length <= 10 && newest) || `lessons ${g.listLessons().length}, wins ${l?.wins}, evidence ${ev.length}`;
});

check("C3a", "order text: 3 wins then 2 fails is template 1", () => {
  const g = fresh(); [true, true, true, false, false].forEach((o, i) => rec(g, o, i));
  const want = `Failed the last 2 times (since ${day(3)}). Before that it worked 3 times.`;
  return text(g) === want || text(g);
});
check("C3b", "order text: win after fails is template 2", () => {
  const g = fresh(); [false, false, true].forEach((o, i) => rec(g, o, i));
  const want = `Worked the last 1 time (since ${day(2)}). Before that it failed 2 times.`;
  return text(g) === want || text(g);
});
check("C3c", "order text: only wins is template 3, only fails is template 4", () => {
  const a = fresh(); [true, true, true, true].forEach((o, i) => rec(a, o, i));
  const b = fresh(); [false, false].forEach((o, i) => rec(b, o, i));
  return (text(a) === "Worked 4 times. No failures." && text(b) === "Failed 2 times. Never worked.") || `${text(a)} | ${text(b)}`;
});

check("C4a", "contradiction record: 3 wins then 2 fails gives 1 change at the first fail", () => {
  const g = fresh(); [true, true, true, false, false].forEach((o, i) => rec(g, o, i));
  const l = lesson(g); return (l.flips === 1 && l.lastFlipAt === T0 + 3 * DAY) || JSON.stringify({ flips: l.flips, at: l.lastFlipAt });
});
check("C4b", "contradiction record: win, fail, win, fail gives 3 changes", () => {
  const g = fresh(); [true, false, true, false].forEach((o, i) => rec(g, o, i));
  return lesson(g).flips === 3 || lesson(g).flips;
});

// C5: the frozen snapshot made by the code before Phase 1
const OLD = (() => { try { return readFileSync(new URL("./fixtures/old_lessons.snap", import.meta.url)); } catch { return null; } })();
const oldCore = () => new GraphCore(Database.importSnapshotSigned(new Uint8Array(OLD), new Uint8Array(32).fill(7)));
check("C5a", "old snapshot loads and keeps wins, fails and lastSeen of all 3 lessons", () => {
  const g = oldCore(); const by = Object.fromEntries(g.listLessons().map((l) => [l.kind, `${l.wins}/${l.fails}/${l.lastSeen}`]));
  return (g.listLessons().length === 3 && by["reveal-menu"] === "4/0/1003" && by["reveal-search"] === "1/2/2002" && by["open-product"] === "2/0/3001") || JSON.stringify(by);
});
check("C5b", "old lessons have 0 evidence and show template 5", () => {
  const g = oldCore(); const m = g.listLessons().find((l) => l.kind === "reveal-menu");
  return (g.listLessons().every((l) => g.evidenceFor(l.id).length === 0) && Obs.describeLesson(m) === "Worked 4 times, failed 0 times. Order unknown (saved before evidence was recorded).") || Obs.describeLesson(m);
});
check("C5c", "one new win on an old lesson: wins 5, 3 lessons, 1 evidence, 0 changes, order known for the last 1 only", () => {
  const g = oldCore(); g.recordLesson("/shop/index.html", "reveal-menu", "Links are behind the menu button", true, T0, { source: "agent", runId: "run-9" });
  const l = g.listLessons().find((x) => x.kind === "reveal-menu");
  const t = Obs.describeLesson(l);
  return (l.wins === 5 && g.listLessons().length === 3 && g.evidenceFor(l.id).length === 1 && l.flips === 0 && t.endsWith("Order known for the last 1 only.")) || `${l.wins} ${g.listLessons().length} ${g.evidenceFor(l.id).length} ${l.flips} ${t}`;
});

check("C6", "deleteLesson removes the lesson and its evidence; evidence count is 0 after all are deleted", () => {
  const g = fresh(); for (let i = 0; i < 5; i++) rec(g, true, i); g.recordLesson(P, "reveal-search", "x", false, T0, { source: "agent", runId: "r" });
  if (g.stats().evidence !== 6) return "evidence before: " + g.stats().evidence;
  for (const l of g.listLessons()) g.deleteLesson(l.id);
  return (g.stats().evidence === 0 && g.stats().lessons === 0) || JSON.stringify(g.stats());
});

check("C7", "signed snapshot round trip keeps evidence, streak and changes", () => {
  const g = fresh(); [true, true, true, false, false].forEach((o, i) => rec(g, o, i, { source: "agent", runId: "run-" + i }));
  const g2 = new GraphCore(Database.importSnapshotSigned(g.db.exportSnapshotSigned(KEY), KEY));
  return (g2.evidenceFor(ID).length === 5 && Obs.describeLesson(g2.listLessons()[0]) === text(g) && g2.listLessons()[0].flips === 1) || "mismatch";
});

check("C8", "a run id that looks like a secret is dropped; no node holds the secret", () => {
  const g = fresh(); rec(g, true, 0, { source: "agent", runId: "password: hunter2 4111 1111 1111 1111" });
  const dump = allNodes(g); const ev = g.evidenceFor(ID);
  return (ev.length === 1 && ev[0].runId === "" && !dump.includes("hunter2") && !dump.includes("4111")) || JSON.stringify(ev);
});

check("C9", "size: snapshot after 100 repeats is at most 1.25 times the snapshot after 10 repeats", () => {
  const run = (n) => { const g = fresh(); for (let i = 0; i < n; i++) rec(g, true, i, { source: "agent", runId: "run-" + i }); return snapBytes(g); };
  const b10 = run(10), b100 = run(100), ratio = b100 / b10;
  console.log(`  INFO C9 bytes after 10 repeats ${b10}, after 100 repeats ${b100}, ratio ${ratio.toFixed(3)} (build: ${Obs ? "phase 1" : "before phase 1"})`);
  return ratio <= 1.25 || ratio.toFixed(3);
});

check("C10a", "site page lists origin, page count, routines and lessons with their texts; empty graph says so", () => {
  const g = fresh();
  const empty = Obs.buildSitePage(g, { origin: "https://example.test", now: T0 });
  if (!empty.includes("Nothing learned yet.")) return "empty: " + empty;
  g.recordPage({ key: P, title: "FixtureMart — Home", links: [{ label: "Cart", key: "/shop/cart.html" }] });
  g.saveRoutine({ id: "r1", name: "Buy buds", goal: "add buds to cart", steps: ["a", "b"], startKey: P, createdAt: T0 }); g.markRoutineRun("r1", true);
  [true, true, true, false, false].forEach((o, i) => rec(g, o, i, { source: "agent", runId: "run-" + i }));
  const md = Obs.buildSitePage(g, { origin: "https://example.test", now: T0 + 9 * DAY });
  const need = ["https://example.test", "2 pages", "Buy buds", "ran 1 time (1 ok, 0 failed)", NOTE, text(g)];
  const miss = need.filter((s) => !md.includes(s));
  return (!miss.length && md === Obs.buildSitePage(g, { origin: "https://example.test", now: T0 + 9 * DAY })) || "missing: " + miss.join(" | ");
});
check("C10b", "site page drops a title that looks like a secret; looksSensitive is false for the whole text", () => {
  const g = fresh(); g.recordPage({ key: "/pay", title: "Card 4111 1111 1111 1111 saved", links: [] });
  rec(g, true, 0, { source: "agent", runId: "run-1" });
  const md = Obs.buildSitePage(g, { origin: "https://example.test", now: T0 });
  return (!md.includes("4111") && !looksSensitive(md)) || md;
});

check("C11", "knows() in the planner is unchanged (still wins > fails)", () => {
  const src = readFileSync(new URL("../src/lib/webTask/planner.ts", import.meta.url), "utf8");
  return src.includes("g.lessonsFor(location.pathname).some((l) => l.kind === kind && l.wins > l.fails)") || "knows() line changed";
});

console.log(`${pass} passed, ${fail} failed${obsError ? ` (observations.ts: ${obsError})` : ""}`);
const jsonAt = process.argv.indexOf("--json"); if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify({ pass, fail, obsModule: Obs ? "present" : "missing", results }, null, 1));
process.exitCode = fail ? 1 : 0;
