/**
 * The trip in progress. In the extension it is in chrome.storage.local, so it stays across sites, page loads and a browser
 * restart. In a website widget it is in localStorage of that site. It holds cities, dates and the chosen flight. No personal data.
 */
import type { TripState } from "./tripAsk.ts";
declare const chrome: any; // only in the extension
export interface Chosen { line: string; title: string; price: number | null; depart: number | null; arrive: number | null }
export interface TripTask { state: TripState; step: "asking" | "opening" | "results" | "chosen" | "review"; url?: string; host?: string; chosen?: Chosen; ts: number }
const KEY = "eo_trip_task";
export const KEEP_MS = 7 * 864e5;
const area = () => { try { return typeof chrome !== "undefined" ? chrome.storage?.local ?? null : null; } catch { return null; } };

export async function loadTrip(): Promise<TripTask | null> {
  let task: TripTask | null = null;
  try {
    const a = area();
    task = a ? ((await a.get(KEY))[KEY] as TripTask | undefined) ?? null : JSON.parse(localStorage.getItem(KEY) || "null");
  } catch { return null; }
  if (!task?.state?.trip || Date.now() - task.ts > KEEP_MS) return null;
  return task;
}
export async function saveTrip(t: Omit<TripTask, "ts">): Promise<void> {
  const v = { ...t, ts: Date.now() };
  try { const a = area(); if (a) await a.set({ [KEY]: v }); else localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked: the trip lives only on this page */ }
}
export async function clearTrip(): Promise<void> {
  try { const a = area(); if (a) await a.remove(KEY); else localStorage.removeItem(KEY); } catch { /* nothing stored */ }
}
