/**
 * Local user profiles. Stored only in this browser (IndexedDB of the current site's origin).
 * A profile holds preferences and owns one graph memory (site map + saved routines).
 */
import { idbAll, idbDelete, idbGet, idbPut } from "./idb";
import { looksSensitive } from "./sensitive";
export { looksSensitive };

export const PROFILE_DB = "eo_profiles";
const STORE = "profiles";
const ACTIVE_KEY = "eo_active_profile";

export interface ProfilePrefs {
  /** Record the pages and links of this site in graph memory. */
  graphMemory: boolean;
  /** Also learn which links the user follows by hand (not only agent clicks). */
  learnFromBrowsing: boolean;
  /** Free text the agent may use, e.g. "ship to my office". Never put passwords or card numbers here. */
  notes: string;
}
export interface Profile { id: string; name: string; createdAt: number; prefs: ProfilePrefs }

export const DEFAULT_PREFS: ProfilePrefs = { graphMemory: true, learnFromBrowsing: true, notes: "" };


function newId(): string {
  const a = new Uint8Array(8); crypto.getRandomValues(a); return "p_" + Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

type Listener = (active: Profile | null) => void;
class ProfileStoreImpl {
  private listeners = new Set<Listener>();
  private cache: Profile | null = null;

  onChange(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const l of this.listeners) l(this.cache); }

  async list(): Promise<Profile[]> {
    return (await idbAll<Profile>(PROFILE_DB, STORE)).map((r) => r.value).sort((a, b) => a.createdAt - b.createdAt);
  }

  async create(name: string, prefs: Partial<ProfilePrefs> = {}): Promise<Profile> {
    const clean = name.trim().slice(0, 40) || "Profile";
    if (looksSensitive(clean) || looksSensitive(prefs.notes || "")) throw new Error("This looks like a password or card number. Profiles do not store secrets.");
    const p: Profile = { id: newId(), name: clean, createdAt: Date.now(), prefs: { ...DEFAULT_PREFS, ...prefs } };
    await idbPut(PROFILE_DB, STORE, p.id, p);
    return p;
  }

  async update(id: string, patch: { name?: string; prefs?: Partial<ProfilePrefs> }): Promise<Profile> {
    const p = await idbGet<Profile>(PROFILE_DB, STORE, id);
    if (!p) throw new Error("Profile not found");
    if (looksSensitive(patch.name || "") || looksSensitive(patch.prefs?.notes || "")) throw new Error("This looks like a password or card number. Profiles do not store secrets.");
    const next: Profile = { ...p, name: patch.name?.trim().slice(0, 40) || p.name, prefs: { ...p.prefs, ...(patch.prefs || {}) } };
    await idbPut(PROFILE_DB, STORE, id, next);
    if (this.cache?.id === id) { this.cache = next; this.emit(); }
    return next;
  }

  async remove(id: string): Promise<void> {
    await idbDelete(PROFILE_DB, STORE, id);
    if (this.activeId() === id) { try { localStorage.removeItem(ACTIVE_KEY); } catch { /* storage blocked */ } this.cache = null; this.emit(); }
  }

  activeId(): string | null { try { return localStorage.getItem(ACTIVE_KEY); } catch { return null; } }

  async setActive(id: string): Promise<Profile> {
    const p = await idbGet<Profile>(PROFILE_DB, STORE, id);
    if (!p) throw new Error("Profile not found");
    try { localStorage.setItem(ACTIVE_KEY, id); } catch { /* storage blocked */ }
    this.cache = p; this.emit(); return p;
  }

  /** The active profile; creates "Default" the first time the agent needs one. */
  async active(): Promise<Profile> {
    if (this.cache) return this.cache;
    const id = this.activeId();
    const found = id ? await idbGet<Profile>(PROFILE_DB, STORE, id) : undefined;
    if (found) { this.cache = found; return found; }
    const all = await this.list();
    const p = all[0] || (await this.create("Default"));
    return this.setActive(p.id);
  }

  peek(): Profile | null { return this.cache; }
  resetCache() { this.cache = null; }
}
export const profileStore = new ProfileStoreImpl();
