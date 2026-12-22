/**
 * Permission center: one consent store and one prompt queue for everything that needs the user's OK
 * (model downloads, voice mode, running a routine).
 *
 * - "always" decisions persist in localStorage under `eo_perm:<scope>` and can be reset from the Permissions list.
 * - "once" means this time only; for model downloads it lasts the page session (the model stays loaded).
 * - One model can start without a prompt: the page reader (llm/pageReader.ts), after a question without an answer, on a device that
 *   can take it. The chat says so with the size and a Stop button (user decision 2026-12-22). A stored "deny" stops that for good.
 * - Every download site checks `hasModelConsent()` itself, so no code path can fetch a model without consent,
 *   whether or not the prompt was shown.
 * - Air-gap mode (`eo_airgap_mode` / `window.EO_AIRGAP`) blocks every download, even with consent.
 */

import type { ModelId } from "./modelRegistry";

export type Decision = "once" | "always" | "deny";

export interface PermissionFact {
  label: string;
  value: string;
}

export interface ConfirmRequest {
  kind: "confirm";
  /** Storage scope, e.g. "model:liquid-lfm" or "run:https://site.example:wf_123" */
  scope: string;
  title: string;
  body?: string;
  facts?: PermissionFact[];
  steps?: string[];
  allowLabel: string;
  /** null hides the "don't ask again" option */
  alwaysLabel: string | null;
  denyLabel: string;
}

export interface ChooseOption {
  id: string;
  label: string;
  description?: string;
  badge?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export interface ChooseRequest {
  kind: "choose";
  scope: string;
  title: string;
  body?: string;
  options: ChooseOption[];
  defaultId?: string;
  confirmLabel: string;
  denyLabel: string;
  /** Show a "Remember my choice" checkbox (checked by default) */
  rememberable: boolean;
}

export type PermissionRequest = ConfirmRequest | ChooseRequest;

export interface PermissionResult {
  decision: Decision;
  /** Selected option id for "choose" requests */
  choice?: string;
}

interface StoredDecision {
  decision: "always" | "deny";
  choice?: string;
  at: number;
  label?: string;
}

type HostListener = (req: PermissionRequest | null, manager: boolean) => void;

const PREFIX = "eo_perm:";
const sessionGrants = new Map<string, PermissionResult>();

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isAirgap(): boolean {
  try {
    return (window as any).EO_AIRGAP === true || storage()?.getItem("eo_airgap_mode") === "true";
  } catch {
    return false;
  }
}

export function getStored(scope: string): StoredDecision | null {
  try {
    const raw = storage()?.getItem(PREFIX + scope);
    return raw ? (JSON.parse(raw) as StoredDecision) : null;
  } catch {
    return null;
  }
}

function setStored(scope: string, value: StoredDecision) {
  try {
    storage()?.setItem(PREFIX + scope, JSON.stringify(value));
  } catch {}
}

export function resetDecision(scope: string) {
  sessionGrants.delete(scope);
  try {
    storage()?.removeItem(PREFIX + scope);
  } catch {}
  notifyChange();
}

export function listDecisions(): Array<{ scope: string } & StoredDecision> {
  const out: Array<{ scope: string } & StoredDecision> = [];
  const s = storage();
  if (!s) return out;
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i);
    if (!key || !key.startsWith(PREFIX)) continue;
    const v = getStored(key.slice(PREFIX.length));
    if (v) out.push({ scope: key.slice(PREFIX.length), ...v });
  }
  return out.sort((a, b) => b.at - a.at);
}

export function resetAll() {
  for (const d of listDecisions()) resetDecision(d.scope);
  sessionGrants.clear();
  notifyChange();
}

/** True when the user allowed this model (always, or once in this session) and air-gap mode is off. */
export function hasModelConsent(id: ModelId): boolean {
  if (isAirgap()) return false;
  const scope = `model:${id}`;
  const s = sessionGrants.get(scope);
  if (s && s.decision !== "deny") return true;
  return getStored(scope)?.decision === "always";
}

export function grantModel(id: ModelId, decision: "once" | "always", label?: string) {
  const scope = `model:${id}`;
  sessionGrants.set(scope, { decision });
  if (decision === "always") setStored(scope, { decision: "always", at: Date.now(), label });
  notifyChange();
}

/** The user turned this model off. It never starts by itself again; "Turn on" in the settings still works. */
export function denyModel(id: ModelId, label?: string) {
  const scope = `model:${id}`;
  sessionGrants.delete(scope);
  setStored(scope, { decision: "deny", at: Date.now(), label });
  notifyChange();
}

/**
 * One-time migration from the single legacy flag. The old "Enable" banner only described the Liquid model, so a
 * legacy grant maps to the Liquid model alone; every other model asks again. These grants were for LFM2.5 (scope
 * "model:liquid-lfm"). The current model, LFM3, uses scope "model:liquid-lfm3", so it asks again.
 */
export function migrateLegacyConsent() {
  const s = storage();
  if (!s || s.getItem("eo_perm_migrated") === "1") return;
  try {
    const liquid = s.getItem("eo_liquid_model_permission");
    const legacy = s.getItem("eo_ondevice_model_permission") || s.getItem("g4_ondevice_model_permission");
    if (liquid === "granted" || legacy === "granted") {
      setStored("model:liquid-lfm", { decision: "always", at: Date.now(), label: "Liquid LFM2.5-1.2B download" });
    } else if (liquid === "declined" || legacy === "declined") {
      setStored("model:liquid-lfm", { decision: "deny", at: Date.now(), label: "Liquid LFM2.5-1.2B download" });
    }
    s.setItem("eo_perm_migrated", "1");
  } catch {}
}

// ---------------------------------------------------------------- prompt queue

let hostListener: HostListener | null = null;
const queue: Array<{ req: PermissionRequest; resolve: (r: PermissionResult) => void }> = [];
let managerOpen = false;
const changeListeners = new Set<() => void>();

function notifyChange() {
  for (const l of changeListeners) l();
}

export function onPermissionsChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function render() {
  hostListener?.(queue[0]?.req ?? null, managerOpen);
}

/** The prompt host (PermissionPrompt) registers here. Only one host renders at a time. */
export function registerHost(listener: HostListener): () => void {
  hostListener = listener;
  render();
  return () => {
    if (hostListener === listener) hostListener = null;
  };
}

/**
 * Ask the user. Resolves immediately when an "always" or "deny" decision is stored for the scope, or a "once"
 * grant exists in this session.
 */
export function ask(req: PermissionRequest): Promise<PermissionResult> {
  const stored = getStored(req.scope);
  if (stored) return Promise.resolve({ decision: stored.decision, choice: stored.choice });
  const session = sessionGrants.get(req.scope);
  if (session) return Promise.resolve(session);
  return new Promise((resolve) => {
    queue.push({ req, resolve });
    if (queue.length === 1) render();
  });
}

/** Called by the prompt host when the user answers the request at the head of the queue. */
export function answer(result: PermissionResult, remember: boolean) {
  const head = queue.shift();
  if (!head) return;
  const { req } = head;
  if (result.decision === "always" || (remember && result.decision !== "deny" && req.kind === "choose")) {
    setStored(req.scope, { decision: "always", choice: result.choice, at: Date.now(), label: req.title });
    result = { ...result, decision: "always" };
  } else if (result.decision === "once" && req.scope.startsWith("model:")) {
    // A one-time download grant lasts the session (the model stays loaded). Anything else, such as running a
    // routine, is allowed for this one time only and asks again next time.
    sessionGrants.set(req.scope, result);
  }
  head.resolve(result);
  notifyChange();
  render();
}

export function openPermissionManager() {
  managerOpen = true;
  render();
}

export function closePermissionManager() {
  managerOpen = false;
  render();
}
