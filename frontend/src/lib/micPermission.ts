/**
 * Microphone permission: why the mic did not start, and what the user can do about it.
 *
 * Browser rule (all current browsers): after the user chose "Block", a page cannot show the permission prompt again.
 * getUserMedia() then fails at once. Only the user can undo it, in the browser's site settings. So:
 * - "ask": the prompt was closed or never answered. A click on "Allow microphone" calls getUserMedia() again, and the
 *   browser shows its real prompt.
 * - "blocked": the page shows short steps for this browser, and watchMicPermission() restarts voice mode by itself
 *   when the setting changes. If the user sets it to "Ask", the next "Try again" shows the real prompt.
 *
 * Checked 2026-12-13 in Chrome 158: the built-in <usermedia> element (HTMLUserMediaElement) can re-ask after a block,
 * but its button reads "Use microphone and camera" for every attribute form tried. Not used: we never need the camera.
 */

export type MicIssueKind = "ask" | "blocked" | "no-device" | "busy" | "insecure" | "other";

export interface MicIssue {
  kind: MicIssueKind;
  /** One short sentence for the voice bar. */
  message: string;
  /** Steps to unblock the mic in this browser (kind "blocked" only). */
  steps?: string[];
  /** The browser's error name, e.g. NotAllowedError. */
  errorName?: string;
}

export type MicPermissionState = "granted" | "denied" | "prompt" | "unknown";

/** The browser's stored microphone decision for this site. "unknown" where the Permissions API has no "microphone". */
export async function micPermissionState(): Promise<MicPermissionState> {
  try {
    const s = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return (s?.state as MicPermissionState) ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Steps to allow the microphone again, for the browser in `ua`. */
export function blockedSteps(ua: string = typeof navigator !== "undefined" ? navigator.userAgent : "", host = typeof location !== "undefined" ? location.hostname : "this site"): string[] {
  const isFirefox = /Firefox\//.test(ua);
  const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua);
  if (isSafari)
    return [`In the menu bar, open Safari > Settings for ${host}.`, `Set Microphone to "Allow" or "Ask".`];
  if (isFirefox)
    return ["Click the crossed-out microphone icon in the address bar.", `Remove the "Blocked" setting next to "Use the microphone".`];
  return ["Click the site settings icon at the left of the web address.", `Set Microphone to "Allow" (or "Ask", then press "Ask for microphone permission").`];
}

/**
 * The browser's own settings page for this site, for Chrome and Edge. A page cannot open it (browsers block links to
 * chrome:// pages), so the user copies it into the address bar. Null for other browsers.
 */
export function siteSettingsAddress(
  ua: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
  origin = typeof location !== "undefined" ? location.origin : "",
): string | null {
  if (!origin.startsWith("http")) return null;
  const scheme = /Edg\//.test(ua) ? "edge" : /Chrome\/|Chromium\//.test(ua) && !/OPR\//.test(ua) ? "chrome" : null;
  return scheme ? `${scheme}://settings/content/siteDetails?site=${encodeURIComponent(origin)}` : null;
}

/** Turns a getUserMedia() error (or a SpeechRecognition error code) into a MicIssue. */
export async function classifyMicError(err: unknown): Promise<MicIssue> {
  const name = typeof err === "string" ? err : (err as { name?: string })?.name || "Error";
  const msg = typeof err === "string" ? err : (err as { message?: string })?.message || String(err);
  // The stored decision decides "blocked", whatever the error name (headless Chromium reports NotSupportedError).
  const state = await micPermissionState();
  if (state === "denied")
    return { kind: "blocked", errorName: name, message: "Voice mode is waiting for the microphone.", steps: blockedSteps() };
  if (name === "NotAllowedError" || name === "not-allowed" || name === "PermissionDeniedError")
    return { kind: "ask", errorName: name, message: "Voice mode needs the microphone. Allow it to talk." };
  if (name === "SecurityError" || (typeof window !== "undefined" && window.isSecureContext === false))
    return { kind: "insecure", errorName: name, message: "The microphone works only on https pages." };
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "audio-capture")
    return { kind: "no-device", errorName: name, message: "No microphone was found. Connect one and try again." };
  if (name === "NotReadableError" || name === "AbortError")
    return { kind: "busy", errorName: name, message: "Another app is using the microphone. Close it and try again." };
  return { kind: "other", errorName: name, message: `The microphone did not start (${msg}).` };
}

/**
 * Calls onGranted once when the microphone permission becomes "granted" (the user changed the site setting).
 * Returns a function that stops watching. Does nothing where the Permissions API has no "microphone".
 */
export async function watchMicPermission(onGranted: () => void): Promise<() => void> {
  let status: PermissionStatus | undefined;
  try {
    status = await navigator.permissions?.query({ name: "microphone" as PermissionName });
  } catch {
    return () => undefined;
  }
  if (!status) return () => undefined;
  const s = status;
  const handler = () => {
    if (s.state === "granted") {
      s.removeEventListener("change", handler);
      onGranted();
    }
  };
  s.addEventListener("change", handler);
  return () => s.removeEventListener("change", handler);
}
