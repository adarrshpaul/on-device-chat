/**
 * Graph memory core: the site map and learned routines of ONE profile, stored in a GrafeoDB database.
 * Pure logic, no browser APIs, so Node tests can drive it with the real WASM engine.
 *
 * Schema (GQL, labelled property graph):
 *   (:Page {key, title, h1, visits, lastSeen})       key = pathname + search of a same-origin page
 *   (:Page)-[:NAV {label, seen}]->(:Page)             a link seen on the page; seen = times it was followed
 *   (:Routine {id, name, goal, steps, runs, ok, fail, createdAt})-[:STARTS_AT]->(:Page)
 *   (:Lesson {id, path, kind, note, wins, fails, lastSeen, tracked, streakOk, streakLen, streakSince, prevLen, flips, lastFlipAt})-[:ABOUT]->(:Page)
 *   (:Evidence {id, lesson, seq, ts, ok, source, runId})-[:SUPPORTS]->(:Lesson)    newest EVIDENCE_CAP per lesson
 * IndexedDB is origin-scoped, so one database only ever holds pages of one origin.
 */
import type { GrafeoDatabase } from "./grafeoLoader";

export interface PageObservation {
  key: string;
  title: string;
  h1?: string;
  links: Array<{ label: string; key: string }>;
}
export interface PageMatch { key: string; title: string; score: number; labels: string[] }
export interface PathHop { label: string; from: string; to: string }
export interface RoutineRecord {
  id: string; name: string; goal: string; steps: string[]; startKey: string;
  runs: number; ok: number; fail: number; createdAt: number;
}

const STOP = new Set(["the", "a", "an", "my", "to", "page", "go", "open", "please", "me", "of", "on", "for", "and", "this", "your", "our", "section"]);
export function tokens(s: string): string[] {
  return (s || "").toLowerCase().replace(/\.html?\b/g, " ").split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t)).map((t) => t.replace(/s$/, ""));
}

/**
 * A lesson keeps its id, note, wins, fails and lastSeen. Phase 1 adds the ORDER of outcomes (all exact, kept on the lesson):
 * tracked = outcomes counted since tracking began (0 for lessons saved before Phase 1), streakOk/streakLen/streakSince = the current run of
 * equal outcomes, prevLen = length of the run before it (0 when unknown), flips = how often the outcome changed, lastFlipAt = when.
 */
export interface LessonRecord {
  id: string; path: string; kind: string; note: string; wins: number; fails: number; lastSeen: number;
  tracked: number; streakOk: boolean | null; streakLen: number; streakSince: number; prevLen: number; flips: number; lastFlipAt: number;
}
/** One outcome that supports a lesson. Only the newest EVIDENCE_CAP are kept per lesson. No free text. */
export interface EvidenceRecord { id: string; lesson: string; seq: number; ts: number; ok: boolean; source: string; runId: string }
export interface LessonRef { source?: string; runId?: string }
export const EVIDENCE_CAP = 10;
const EVIDENCE_SOURCES = new Set(["agent", "routine", "manual"]);
const RUN_ID = /^[A-Za-z0-9_-]{1,40}$/;
const LESSON_COLS = "l.id AS id, l.path AS path, l.kind AS kind, l.note AS note, l.wins AS wins, l.fails AS fails, l.lastSeen AS lastSeen, " +
  "l.tracked AS tracked, l.streakOk AS streakOk, l.streakLen AS streakLen, l.streakSince AS streakSince, l.prevLen AS prevLen, l.flips AS flips, l.lastFlipAt AS lastFlipAt";

type Row = Record<string, unknown>;

export class GraphCore {
  db: GrafeoDatabase;
  constructor(db: GrafeoDatabase) {
    this.db = db;
  }

  private q(query: string, params?: Record<string, unknown>): Row[] {
    const r = params ? this.db.executeWithParams(query, params) : this.db.execute(query);
    return (Array.isArray(r) ? r : []) as Row[];
  }

  recordPage(obs: PageObservation, now = Date.now()): void {
    const title = (obs.title || "").slice(0, 160);
    const h1 = (obs.h1 || "").slice(0, 160);
    this.q("MERGE (p:Page {key: $key})", { key: obs.key });
    this.q("MATCH (p:Page {key: $key}) SET p.title = $title, p.h1 = $h1, p.lastSeen = $now, p.visits = coalesce(p.visits, 0) + 1", { key: obs.key, title, h1, now });
    const seen = new Set<string>();
    for (const l of obs.links.slice(0, 120)) {
      if (!l.key || l.key === obs.key || seen.has(l.key)) continue;
      seen.add(l.key);
      const label = (l.label || "").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!label) continue;
      this.q("MERGE (p:Page {key: $key})", { key: l.key });
      this.q("MATCH (a:Page {key: $a}), (b:Page {key: $b}) MERGE (a)-[e:NAV]->(b) SET e.label = $label", { a: obs.key, b: l.key, label });
    }
  }

  recordTransition(from: string, to: string, label: string): void {
    if (!from || !to || from === to) return;
    this.q("MERGE (p:Page {key: $key})", { key: from });
    this.q("MERGE (p:Page {key: $key})", { key: to });
    this.q("MATCH (a:Page {key: $a}), (b:Page {key: $b}) MERGE (a)-[e:NAV]->(b) SET e.seen = coalesce(e.seen, 0) + 1, e.label = coalesce(e.label, $label)", { a: from, b: to, label: label.slice(0, 80) });
  }

  /** Pages whose title, heading, path or incoming link labels match the target words. */
  /** Every known page with the text that names it (title, h1, labels of links pointing to it). For semantic recall. */
  pageDocs(): Array<{ key: string; title: string; h1: string; labels: string[] }> {
    const pages = this.q("MATCH (p:Page) RETURN p.key AS key, p.title AS title, p.h1 AS h1");
    const labels = this.q("MATCH (a:Page)-[e:NAV]->(p:Page) RETURN p.key AS key, e.label AS label");
    const byKey = new Map<string, string[]>();
    for (const r of labels) { const k = String(r.key); if (!byKey.has(k)) byKey.set(k, []); if (r.label) byKey.get(k)!.push(String(r.label)); }
    return pages.map((p) => ({ key: String(p.key), title: String(p.title || p.key), h1: String(p.h1 || ""), labels: [...new Set(byKey.get(String(p.key)) || [])].slice(0, 5) }));
  }

  findPages(target: string, excludeKey?: string): PageMatch[] {
    const want = tokens(target);
    if (!want.length) return [];
    const pages = this.q("MATCH (p:Page) RETURN p.key AS key, p.title AS title, p.h1 AS h1");
    const labels = this.q("MATCH (a:Page)-[e:NAV]->(p:Page) RETURN p.key AS key, e.label AS label");
    const byKey = new Map<string, string[]>();
    for (const r of labels) { const k = String(r.key); if (!byKey.has(k)) byKey.set(k, []); if (r.label) byKey.get(k)!.push(String(r.label)); }
    const out: PageMatch[] = [];
    for (const p of pages) {
      const key = String(p.key);
      if (key === excludeKey) continue;
      const lbls = byKey.get(key) || [];
      const fields = [String(p.title || ""), String(p.h1 || ""), key.split("?")[0], ...lbls];
      const have = new Set(fields.flatMap(tokens));
      const hit = want.filter((t) => have.has(t)).length;
      if (!hit) continue;
      // Full coverage of the wanted words matters most; short exact labels beat long pages.
      const score = hit / want.length + (lbls.some((l) => tokens(l).join(" ") === want.join(" ")) ? 0.25 : 0);
      out.push({ key, title: String(p.title || key), score, labels: [...new Set(lbls)].slice(0, 5) });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /** Shortest known click path (GQL ANY SHORTEST), or null when the graph has no path. */
  pathTo(from: string, to: string, maxHops = 6): PathHop[] | null {
    if (from === to) return [];
    const rows = this.q(`MATCH p = ANY SHORTEST (a:Page {key: $from})-[:NAV]->{1,${Math.max(1, Math.min(maxHops, 8))}}(b:Page {key: $to}) RETURN p`, { from, to });
    const p = rows[0]?.p as { nodes?: Array<Row>; edges?: Array<Row> } | undefined;
    if (!p?.edges?.length || !p.nodes) return null;
    const idToKey = new Map(p.nodes.map((n) => [n._id, String(n.key)]));
    return p.edges.map((e) => ({ label: String(e.label || ""), from: idToKey.get(e._source) || "", to: idToKey.get(e._target) || "" }));
  }

  saveRoutine(r: Omit<RoutineRecord, "runs" | "ok" | "fail" | "createdAt"> & Partial<RoutineRecord>): void {
    this.q("MERGE (r:Routine {id: $id})", { id: r.id });
    this.q("MATCH (r:Routine {id: $id}) SET r.name = $name, r.goal = $goal, r.steps = $steps, r.runs = $runs, r.ok = $ok, r.fail = $fail, r.createdAt = $createdAt",
      { id: r.id, name: r.name, goal: r.goal, steps: JSON.stringify(r.steps), runs: r.runs ?? 0, ok: r.ok ?? 0, fail: r.fail ?? 0, createdAt: r.createdAt ?? Date.now() });
    this.q("MERGE (p:Page {key: $key})", { key: r.startKey });
    this.q("MATCH (r:Routine {id: $id}), (p:Page {key: $key}) MERGE (r)-[:STARTS_AT]->(p)", { id: r.id, key: r.startKey });
  }

  markRoutineRun(id: string, ok: boolean): void {
    this.q(`MATCH (r:Routine {id: $id}) SET r.runs = coalesce(r.runs, 0) + 1, r.${ok ? "ok" : "fail"} = coalesce(r.${ok ? "ok" : "fail"}, 0) + 1`, { id });
  }

  listRoutines(): RoutineRecord[] {
    return this.q("MATCH (r:Routine)-[:STARTS_AT]->(p:Page) RETURN r.id AS id, r.name AS name, r.goal AS goal, r.steps AS steps, r.runs AS runs, r.ok AS ok, r.fail AS fail, r.createdAt AS createdAt, p.key AS startKey")
      .map((r) => ({ id: String(r.id), name: String(r.name), goal: String(r.goal), steps: safeParse(r.steps), startKey: String(r.startKey),
        runs: Number(r.runs || 0), ok: Number(r.ok || 0), fail: Number(r.fail || 0), createdAt: Number(r.createdAt || 0) }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  findRoutineByGoal(goal: string): RoutineRecord | null {
    const g = goal.trim().toLowerCase();
    return this.listRoutines().find((r) => r.goal.trim().toLowerCase() === g || r.name.trim().toLowerCase() === g) || null;
  }

  deleteRoutine(id: string): void {
    this.q("MATCH (r:Routine {id: $id}) DETACH DELETE r", { id });
  }

  /**
   * A lesson is something that happened on a page path and what worked: kind = "reveal-menu", "reveal-search",
   * "open-product" ... wins/fails count how often it worked. Linked to the Page node when that page is known.
   * Phase 1: each outcome also adds one Evidence node (time, outcome, source, run id; no free text) and updates the streak.
   * Only the newest EVIDENCE_CAP entries stay. The counts and the streak stay exact beyond the cap.
   */
  recordLesson(path: string, kind: string, note: string, ok: boolean, now = Date.now(), ref: LessonRef = {}): void {
    const id = `${path}|${kind}`;
    this.q("MERGE (l:Lesson {id: $id})", { id });
    const cur = this.q("MATCH (l:Lesson {id: $id}) RETURN l.tracked AS tracked, l.streakOk AS streakOk, l.streakLen AS streakLen, l.streakSince AS streakSince, l.prevLen AS prevLen, l.flips AS flips, l.lastFlipAt AS lastFlipAt", { id })[0] ?? {};
    const tracked = Number(cur.tracked || 0);
    let streakLen = 1, streakSince = now, prevLen = 0, flips = Number(cur.flips || 0), lastFlipAt = Number(cur.lastFlipAt || 0);
    if (tracked > 0) {
      if (Boolean(Number(cur.streakOk)) === ok) { streakLen = Number(cur.streakLen || 0) + 1; streakSince = Number(cur.streakSince || now); prevLen = Number(cur.prevLen || 0); }
      else { flips += 1; lastFlipAt = now; prevLen = Number(cur.streakLen || 0); }
    }
    const seq = tracked + 1;
    this.q("MATCH (l:Lesson {id: $id}) SET l.path = $path, l.kind = $kind, l.note = $note, l.lastSeen = $now, l.wins = coalesce(l.wins, 0) + $w, l.fails = coalesce(l.fails, 0) + $f, " +
      "l.tracked = $seq, l.streakOk = $ok, l.streakLen = $streakLen, l.streakSince = $streakSince, l.prevLen = $prevLen, l.flips = $flips, l.lastFlipAt = $lastFlipAt",
      { id, path, kind, note: note.slice(0, 200), now, w: ok ? 1 : 0, f: ok ? 0 : 1, seq, ok: ok ? 1 : 0, streakLen, streakSince, prevLen, flips, lastFlipAt });
    this.q("MATCH (l:Lesson {id: $id}), (p:Page {key: $path}) MERGE (l)-[:ABOUT]->(p)", { id, path });
    const eid = `${id}#${seq}`;
    const source = EVIDENCE_SOURCES.has(String(ref.source)) ? String(ref.source) : "agent";
    const runId = RUN_ID.test(String(ref.runId ?? "")) ? String(ref.runId) : "";
    this.q("MERGE (e:Evidence {id: $eid})", { eid });
    this.q("MATCH (e:Evidence {id: $eid}) SET e.lesson = $id, e.seq = $seq, e.ts = $now, e.ok = $ok, e.source = $source, e.runId = $runId", { eid, id, seq, now, ok: ok ? 1 : 0, source, runId });
    this.q("MATCH (e:Evidence {id: $eid}), (l:Lesson {id: $id}) MERGE (e)-[:SUPPORTS]->(l)", { eid, id });
    if (seq > EVIDENCE_CAP) this.q("MATCH (e:Evidence {lesson: $id}) WHERE e.seq <= $cut DETACH DELETE e", { id, cut: seq - EVIDENCE_CAP });
  }

  private lessonRows(rows: Row[]): LessonRecord[] {
    return rows.map((r) => ({
      id: String(r.id), path: String(r.path), kind: String(r.kind), note: String(r.note || ""), wins: Number(r.wins || 0), fails: Number(r.fails || 0), lastSeen: Number(r.lastSeen || 0),
      tracked: Number(r.tracked || 0), streakOk: Number(r.tracked || 0) > 0 ? Boolean(Number(r.streakOk)) : null, streakLen: Number(r.streakLen || 0), streakSince: Number(r.streakSince || 0),
      prevLen: Number(r.prevLen || 0), flips: Number(r.flips || 0), lastFlipAt: Number(r.lastFlipAt || 0),
    })).sort((a, b) => b.lastSeen - a.lastSeen);
  }
  lessonsFor(path: string): LessonRecord[] {
    return this.lessonRows(this.q(`MATCH (l:Lesson {path: $path}) RETURN ${LESSON_COLS}`, { path }));
  }
  listLessons(): LessonRecord[] {
    return this.lessonRows(this.q(`MATCH (l:Lesson) RETURN ${LESSON_COLS}`));
  }
  /** The newest outcomes that support one lesson (at most EVIDENCE_CAP), newest first. */
  evidenceFor(lessonId: string): EvidenceRecord[] {
    return this.q("MATCH (e:Evidence {lesson: $id}) RETURN e.id AS id, e.lesson AS lesson, e.seq AS seq, e.ts AS ts, e.ok AS ok, e.source AS source, e.runId AS runId", { id: lessonId })
      .map((r) => ({ id: String(r.id), lesson: String(r.lesson), seq: Number(r.seq || 0), ts: Number(r.ts || 0), ok: Boolean(Number(r.ok)), source: String(r.source || "agent"), runId: String(r.runId || "") }))
      .sort((a, b) => b.seq - a.seq);
  }
  /** Pages seen most often, for the site page. */
  topPages(limit = 5): Array<{ key: string; title: string; visits: number }> {
    return this.q("MATCH (p:Page) RETURN p.key AS key, p.title AS title, p.visits AS visits")
      .map((r) => ({ key: String(r.key), title: String(r.title || ""), visits: Number(r.visits || 0) }))
      .filter((p) => p.visits > 0).sort((a, b) => b.visits - a.visits || a.key.localeCompare(b.key)).slice(0, limit);
  }
  deleteLesson(id: string): void {
    this.q("MATCH (e:Evidence {lesson: $id}) DETACH DELETE e", { id });
    this.q("MATCH (l:Lesson {id: $id}) DETACH DELETE l", { id });
  }

  stats(): { pages: number; links: number; routines: number; lessons: number; evidence: number } {
    const n = (s: string) => Number(this.q(s)[0]?.n || 0);
    return { pages: n("MATCH (p:Page) RETURN count(p) AS n"), links: n("MATCH ()-[e:NAV]->() RETURN count(e) AS n"), routines: n("MATCH (r:Routine) RETURN count(r) AS n"), lessons: n("MATCH (l:Lesson) RETURN count(l) AS n"), evidence: n("MATCH (e:Evidence) RETURN count(e) AS n") };
  }
}

function safeParse(v: unknown): string[] {
  try { const a = JSON.parse(String(v)); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
