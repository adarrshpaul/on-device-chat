import React, { useCallback, useEffect, useState } from "react";
import { profileStore, looksSensitive, type Profile } from "../lib/memory/profileStore";
import { graphMemory, type GraphStatus } from "../lib/memory/graphMemory";
import type { RoutineRecord, LessonRecord, EvidenceRecord } from "../lib/memory/graphCore";
import { buildSitePage, describeEvidence, describeLesson } from "../lib/memory/observations";
import { deleteAllLocalData, deleteProfile, exportAllLocalData, exportProfile, importProfile } from "../lib/memory/localData";
import { activateMemory } from "../lib/webTask/recorder";
import { disableLiquid, enableLiquid, liquidOn, webgpuAvailable } from "../lib/smart/liquidHelper";
import { MODEL_REGISTRY, formatSize } from "../lib/modelRegistry";
import { liquidDecisionModel } from "../lib/liquidDecisionModel";
import { disableReader, enableReader, getReaderState, onReaderState, readerOn } from "../lib/llm/pageReader";
import { semanticOn, semanticCount, wipeSemantic } from "../lib/memory/semanticRecall";
import { grantModel, resetDecision } from "../lib/permissions";
import { activeNaturalVoice, disableNaturalVoice, enableNaturalVoice, getNaturalVoiceState, naturalVoiceOn, naturalVoiceSupported, onNaturalVoiceState, type NaturalVoiceKind } from "../lib/tts/naturalVoice";

interface Props { onRunRoutine: (goal: string) => void }

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const btn = "min-h-[44px] px-3 rounded-[8px] text-[13px] font-medium border border-white/10 bg-white/5 hover:bg-white/10 text-gray-100 cursor-pointer disabled:opacity-40";
const danger = "min-h-[44px] px-3 rounded-[8px] text-[13px] font-medium border border-red-500/40 bg-red-950/40 hover:bg-red-900/50 text-red-100 cursor-pointer";
const card = "rounded-[10px] border border-white/10 bg-white/[0.03] p-3 space-y-2";

export const ProfilePanel: React.FC<Props> = ({ onRunRoutine }) => {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [active, setActive] = useState<Profile | null>(null);
  const [status, setStatus] = useState<GraphStatus>(graphMemory.status);
  const [stats, setStats] = useState<{ pages: number; links: number; routines: number; lessons: number; evidence: number } | null>(null);
  const [lessons, setLessons] = useState<LessonRecord[]>([]);
  const [evidence, setEvidence] = useState<Record<string, EvidenceRecord[]>>({});
  const [sitePage, setSitePage] = useState("");
  const [routines, setRoutines] = useState<RoutineRecord[]>([]);
  const [newName, setNewName] = useState("");
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState<string>("");
  const [confirmWipe, setConfirmWipe] = useState<"" | "profile" | "all">("");
  const [withModels, setWithModels] = useState(false);
  const [wiped, setWiped] = useState<string>("");

  const refresh = useCallback(async () => {
    try {
      const a = await profileStore.active();
      setActive(a); setNotes(a.prefs.notes); setProfiles(await profileStore.list());
      if (a.prefs.graphMemory) {
        activateMemory();
        const [s, r, l, ev, md] = await graphMemory.read(a.id, (g) => {
          const les = g.listLessons();
          return [g.stats(), g.listRoutines(), les, Object.fromEntries(les.map((x) => [x.id, g.evidenceFor(x.id)])), buildSitePage(g, { origin: location.origin, now: Date.now() })] as const;
        });
        setStats(s); setRoutines(r); setLessons(l); setEvidence(ev); setSitePage(md);
      } else { setStats(null); setRoutines([]); setLessons([]); setEvidence({}); setSitePage(""); }
    } catch (e) { setMsg(`Error: ${(e as Error).message || e}`); }
  }, []);

  useEffect(() => { const u = graphMemory.onStatus(setStatus); refresh(); return u; }, [refresh]);

  const act = (fn: () => Promise<unknown>, ok: string) => async () => {
    try { await fn(); setMsg(ok); await refresh(); } catch (e) { setMsg(`Error: ${(e as Error).message || e}`); }
  };

  const statusLine =
    status.state === "ready" ? `ready${status.loadMs !== undefined ? ` (opened in ${status.loadMs} ms)` : ""}`
    : status.state === "loading" ? "loading the engine (about 1.4 MB, once per visit)…"
    : status.state === "error" ? `unavailable: ${status.error}`
    : "not loaded yet (loads on first use)";

  if (wiped) return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[13px] text-gray-200" data-testid="profile-panel">
      <p role="status" className="text-emerald-300">{wiped}</p>
      <button className={btn} onClick={() => { setWiped(""); refresh(); }}>Start again with a new profile</button>
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-3 text-[13px] text-gray-200" data-testid="profile-panel">
      <p className="text-[12px] text-gray-400">What the agent remembers, in four groups. All of it stays in this browser, for this site only. Nothing is uploaded.</p>

      {active && (
        <section className={card} aria-label="This site">
          <h3 className="text-[13px] font-semibold text-white">This site</h3>
          <p className="text-[12px] text-gray-300" data-testid="graph-status">{status.engine}: {statusLine}</p>
          {stats && <p className="text-[12px] text-gray-400" data-testid="graph-stats">{stats.pages} pages · {stats.links} links · {stats.routines} routines · {stats.lessons} lessons</p>}
          {stats && <p className="text-[12px] text-gray-400" data-testid="evidence-count">{stats.evidence} evidence {stats.evidence === 1 ? "entry" : "entries"} kept (newest 10 per lesson)</p>}
          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" className="w-5 h-5" checked={active.prefs.graphMemory}
              onChange={(e) => act(() => profileStore.update(active.id, { prefs: { graphMemory: e.target.checked } }), e.target.checked ? "Graph memory on." : "Graph memory off. Saved memory is kept until you delete it.")()} />
            <span>Remember this site's pages and links</span>
          </label>
          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" className="w-5 h-5" checked={active.prefs.learnFromBrowsing} disabled={!active.prefs.graphMemory}
              onChange={(e) => act(() => profileStore.update(active.id, { prefs: { learnFromBrowsing: e.target.checked } }), "Saved.")()} />
            <span>Also learn from links I click myself</span>
          </label>
        </section>
      )}

      {active?.prefs.graphMemory && (
        <section className={card} aria-label="My routines">
          <h3 className="text-[13px] font-semibold text-white">My routines</h3>
          {!routines.length && <p className="text-[12px] text-gray-400">No routines yet. A goal with two or more steps that all succeed is saved here.</p>}
          <ul className="space-y-2">
            {routines.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0 flex-1">
                  <div className="text-white text-[13px] break-words">{r.name}</div>
                  <div className="text-[11px] text-gray-400">{r.steps.length} steps · ran {r.runs}× ({r.ok} ok, {r.fail} failed)</div>
                </div>
                <div className="flex gap-2">
                  <button className={btn} onClick={() => onRunRoutine(r.name)}>Run</button>
                  <button className={btn} aria-label={`Delete routine ${r.name}`} onClick={act(() => graphMemory.write(active.id, (g) => g.deleteRoutine(r.id)), "Routine deleted.")}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {active?.prefs.graphMemory && (
        <section className={card} aria-label="Lessons">
          <h3 className="text-[13px] font-semibold text-white">What I learned</h3>
          {!lessons.length && <p className="text-[12px] text-gray-400">Nothing yet. When a page needs a menu or a product page first, the agent notes it here.</p>}
          <ul className="space-y-2" data-testid="lessons-list">
            {lessons.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0 flex-1">
                  <div className="text-white text-[13px] break-words">{l.note}</div>
                  <div className="text-[11px] text-gray-400 break-all">{l.path} · worked {l.wins}×, failed {l.fails}×</div>
                  <div className="text-[11px] text-gray-300" data-testid="lesson-order">{describeLesson(l)}</div>
                  <details className="text-[11px] text-gray-400">
                    <summary className="cursor-pointer min-h-[24px]">Evidence ({(evidence[l.id] || []).length})</summary>
                    {!(evidence[l.id] || []).length && <p>None kept. This lesson was saved before evidence was recorded.</p>}
                    <ul data-testid="lesson-evidence">{(evidence[l.id] || []).map((e) => <li key={e.id}>{describeEvidence(e)}</li>)}</ul>
                  </details>
                </div>
                <button className={btn} aria-label={`Delete lesson ${l.note}`} onClick={act(() => graphMemory.write(active.id, (g) => g.deleteLesson(l.id)), "Lesson deleted.")}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {active?.prefs.graphMemory && (
        <section className={card} aria-label="Site page">
          <h3 className="text-[13px] font-semibold text-white">What I know about this site</h3>
          <p className="text-[12px] text-gray-400">Written from the stored data each time you open this. No model writes it. Nothing is uploaded.</p>
          <details className="text-[12px] text-gray-300">
            <summary className="cursor-pointer min-h-[24px]">Read it</summary>
            <pre className="whitespace-pre-wrap break-words text-[11px] text-gray-300 mt-2" data-testid="site-page">{sitePage}</pre>
          </details>
          <div className="flex flex-wrap gap-2">
            <button className={btn} onClick={() => { downloadText(`edge-operator-memory-${location.hostname || "site"}.md`, sitePage); setMsg("Downloaded the site page as markdown."); }}>Download as markdown</button>
            <button className={btn} onClick={async () => { try { await navigator.clipboard.writeText(sitePage); setMsg("Copied the site page."); } catch { setMsg("Could not copy. Use Download as markdown instead."); } }}>Copy</button>
          </div>
        </section>
      )}

      <section className={card} aria-label="About me">
        <h3 className="text-[13px] font-semibold text-white">About me</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Active profile">
          {profiles.map((p) => (
            <button key={p.id} role="radio" aria-checked={active?.id === p.id} className={`${btn} ${active?.id === p.id ? "!border-emerald-400/70 !bg-emerald-900/30" : ""}`}
              onClick={act(() => profileStore.setActive(p.id), `Switched to ${p.name}.`)}>{p.name}</button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!newName.trim()) return;
          act(async () => { const p = await profileStore.create(newName); await profileStore.setActive(p.id); setNewName(""); }, `Created profile ${newName.trim()}.`)(); }}>
          <label className="sr-only" htmlFor="eo-new-profile">New profile name</label>
          <input id="eo-new-profile" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New profile name" maxLength={40}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-[8px] bg-black/30 border border-white/15 text-[14px] text-white" />
          <button type="submit" className={btn} disabled={!newName.trim()}>Create</button>
        </form>
        {active && (
          <>
          <label className="block text-[12px] text-gray-400" htmlFor="eo-notes">Notes for the agent (no passwords or card numbers)</label>
          <textarea id="eo-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500}
            className="w-full px-3 py-2 rounded-[8px] bg-black/30 border border-white/15 text-[14px] text-white" />
          <button className={btn} onClick={() => { if (looksSensitive(notes)) { setMsg("Not saved: this looks like a password or card number."); return; }
            act(() => profileStore.update(active.id, { prefs: { notes } }), "Notes saved.")(); }}>Save notes</button>
          </>
        )}
      </section>


      {active && (
        <section className={card} aria-label="Your data">
          <h3 className="text-[13px] font-semibold text-white">Your data</h3>
          <SemanticRow btn={btn} profileId={active.id} />
          <ReaderRow btn={btn} />
          <LiquidRow btn={btn} />
          <NaturalVoiceRow btn={btn} />
          <NaturalVoiceRow btn={btn} kind="kokoro" />
          <div className="flex flex-wrap gap-2">
            <button className={btn} onClick={act(async () => download(`edgeoperator-profile-${active.name}.json`, await exportProfile(active.id)), "Profile exported.")}>Export profile</button>
            <label className={`${btn} inline-flex items-center`}>
              Import profile
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return;
                act(async () => { const p = await importProfile(JSON.parse(await f.text())); await profileStore.setActive(p.id); }, "Profile imported.")(); e.target.value = ""; }} />
            </label>
            <button className={btn} onClick={act(async () => download("edgeoperator-all-local-data.json", await exportAllLocalData()), "All local data exported.")}>Export all data</button>
          </div>
          {confirmWipe === "" && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button className={danger} onClick={() => setConfirmWipe("profile")}>Delete this profile…</button>
              <button className={danger} onClick={() => setConfirmWipe("all")}>Delete all my data on this site…</button>
            </div>
          )}
          {confirmWipe === "profile" && (
            <div className="rounded-[8px] border border-red-500/40 p-2 space-y-2" role="alertdialog" aria-label="Confirm profile delete">
              <p>Delete profile <b>{active.name}</b>, its site map and its {routines.length} routines? This cannot be undone. Chats and workflows are shared by all profiles and stay.</p>
              <div className="flex gap-2"><button className={danger} onClick={act(async () => { await deleteProfile(active.id); setConfirmWipe(""); }, "Profile deleted.")}>Delete profile</button>
                <button className={btn} onClick={() => setConfirmWipe("")}>Cancel</button></div>
            </div>
          )}
          {confirmWipe === "all" && (
            <div className="rounded-[8px] border border-red-500/40 p-2 space-y-2" role="alertdialog" aria-label="Confirm delete all data">
              <p>Delete every profile, site map, routine, chat, workflow, voice word and permission the agent stored on this site? This cannot be undone. Data of the site itself is not touched.</p>
              <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={withModels} onChange={(e) => setWithModels(e.target.checked)} />Also delete downloaded AI models</label>
              <div className="flex gap-2"><button className={danger} onClick={async () => {
                // No refresh afterwards: reading the active profile would create a new one and write again.
                try { const r = await deleteAllLocalData({ includeModels: withModels }); setConfirmWipe("");
                  setWiped(`Deleted ${r.idbDeleted.length} databases, ${r.localKeys + r.sessionKeys} stored keys${r.caches.length ? `, ${r.caches.length} model caches` : ""}.` +
                    (r.idbNotDeleted.length ? ` NOT deleted yet (still open in another tab of this site?): ${r.idbNotDeleted.join(", ")}. Close other tabs and try again.` : "") +
                    " Nothing new is stored until you use the agent again.");
                } catch (e) { setMsg(`Error: ${(e as Error).message || e}`); } }}>Delete everything</button>
                <button className={btn} onClick={() => setConfirmWipe("")}>Cancel</button></div>
            </div>
          )}
        </section>
      )}
      {msg && <p role="status" className="text-[12px] text-emerald-300">{msg}</p>}
    </div>
  );
};

/** On/off for the page reader (only on devices with WebGPU). Off is remembered: it does not start by itself again. */
const ReaderRow: React.FC<{ btn: string }> = ({ btn }) => {
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [st, setSt] = useState(getReaderState());
  useEffect(() => { webgpuAvailable().then(setGpu); return onReaderState(setSt); }, []);
  if (!gpu) return null;
  const m = MODEL_REGISTRY["qwen35-reader"]; const on = readerOn();
  const status = !on ? "Off" : st.status === "ready" ? (st.reading ? "On, reading this page" : "On, loaded") : st.status === "loading" ? `Downloading ${Math.round(st.progress * 100)}%` : st.status === "error" ? `Error: ${st.error}` : "On";
  return (
    <div data-testid="reader-row" className="flex flex-wrap items-center gap-2 text-[12.5px] text-gray-200">
      <span>{m.name} page reader ({formatSize(m.sizeMB)}, this device's GPU): <b data-testid="reader-row-status">{status}</b></span>
      {on
        ? <button className={btn} onClick={() => { disableReader().catch(() => undefined); }}>Turn off</button>
        : <button className={btn} onClick={() => { enableReader().catch(() => undefined); }}>Turn on</button>}
    </div>
  );
};

/** On/off for the opt-in Liquid LFM3 helper (only on devices with WebGPU). */
const LiquidRow: React.FC<{ btn: string }> = ({ btn }) => {
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [st, setSt] = useState(liquidDecisionModel.getState());
  const [, force] = useState(0);
  useEffect(() => { webgpuAvailable().then(setGpu); return liquidDecisionModel.onProgress(setSt); }, []);
  if (!gpu) return null;
  const m = MODEL_REGISTRY["liquid-lfm3"]; const on = liquidOn();
  const status = !on ? "Off" : st.status === "ready" ? "On, loaded" : st.status === "loading" ? `Downloading ${Math.round(st.progress * 100)}%` : st.status === "error" ? `Error: ${st.error}` : "On";
  return (
    <div data-testid="liquid-row" className="flex flex-wrap items-center gap-2 text-[12.5px] text-gray-200">
      <span>{m.name} helper ({formatSize(m.sizeMB)}, this device's GPU): <b data-testid="liquid-status">{status}</b></span>
      {on
        ? <button className={btn} onClick={() => { disableLiquid(); force((n) => n + 1); }}>Turn off</button>
        : <button className={btn} onClick={() => { enableLiquid().catch(() => undefined); force((n) => n + 1); }}>Turn on</button>}
    </div>
  );
};

/**
 * On/off for a natural voice, only on devices with WebGPU. Hands-free voice mode turns the high quality one on.
 * "kitten" = standard (KittenTTS 2 nano, small). "kokoro" = high quality (Kokoro-82M, a large download). When both are on,
 * the high quality voice speaks, and the row of the other one says it waits.
 */
const NaturalVoiceRow: React.FC<{ btn: string; kind?: NaturalVoiceKind }> = ({ btn, kind = "kitten" }) => {
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [st, setSt] = useState(getNaturalVoiceState());
  const [, force] = useState(0);
  useEffect(() => { naturalVoiceSupported().then(setGpu); return onNaturalVoiceState(setSt); }, []);
  if (!gpu) return null;
  const hq = kind === "kokoro";
  const m = MODEL_REGISTRY[hq ? "kokoro-tts" : "kitten-tts"]; const on = naturalVoiceOn(kind); const speaks = activeNaturalVoice() === kind;
  const status = !on ? "Off"
    : !speaks ? "On, waiting (the high quality voice speaks)"
    : st.status === "ready" ? "On, loaded" : st.status === "loading" ? (hq ? "Downloading (large)" : "Downloading") : st.status === "error" ? `Error: ${st.error}` : "On";
  const tid = hq ? "natural-voice-hq" : "natural-voice";
  return (
    <div data-testid={`${tid}-row`} className="flex flex-wrap items-center gap-2 text-[12.5px] text-gray-200">
      <span>{hq ? "High quality natural voice" : "Natural voice for spoken replies"} ({m.name}, {formatSize(m.sizeMB)}, {m.license}): <b data-testid={`${tid}-status`}>{status}</b></span>
      {on
        ? <button className={btn} onClick={async () => { await disableNaturalVoice(kind); force((n) => n + 1); }}>Turn off</button>
        : <button className={btn} onClick={() => { enableNaturalVoice(kind).catch(() => undefined).finally(() => force((n) => n + 1)); }}>Turn on</button>}
    </div>
  );
};

/** On/off for memory search by meaning (MiniLM, opt-in, separate consent from the chat tier). */
const SemanticRow: React.FC<{ btn: string; profileId: string }> = ({ btn, profileId }) => {
  const [n, setN] = useState(0); const [, force] = useState(0);
  const on = semanticOn();
  useEffect(() => { semanticCount(profileId).then(setN); }, [profileId, on]);
  const m = MODEL_REGISTRY["minilm-memory"];
  return (
    <div data-testid="semantic-row" className="flex flex-wrap items-center gap-2 text-[12.5px] text-gray-200">
      <span>Search memory by meaning ({m.name}, {formatSize(m.sizeMB)}): <b data-testid="semantic-status">{on ? `On, ${n} pages indexed` : "Off"}</b></span>
      {on
        ? <button className={btn} onClick={async () => { resetDecision("model:minilm-memory"); await wipeSemantic(profileId); setN(0); force((x) => x + 1); }}>Turn off</button>
        : <button className={btn} onClick={() => { grantModel("minilm-memory", "always", `${m.name} download`); force((x) => x + 1); }}>Turn on</button>}
    </div>
  );
};
