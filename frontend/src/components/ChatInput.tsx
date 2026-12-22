import React, { useState, useRef, useEffect } from "react";
import { ArrowUp, Square, X, Mic, Check, Volume2 } from "lucide-react";
import { TierInfo } from "../lib/escalationManager";
import { VoiceEngine } from "../lib/voiceEngine";
import type { ListenMode } from "../lib/voiceConversation";
import { VoiceLoopState } from "../lib/voiceConversation";
import { loadNaturalVoice, voiceModeWantsNaturalVoice } from "../lib/tts/naturalVoice";
import { ask, getStored, grantModel, hasModelConsent, resetDecision } from "../lib/permissions";
import { MODEL_REGISTRY, formatSize } from "../lib/modelRegistry";
import { blockedSteps, siteSettingsAddress, type MicIssue } from "../lib/micPermission";

interface ChatInputProps {
  inputValue: string;
  isReady: boolean;
  isLoading: boolean;
  currentTierInfo: TierInfo;
  onInputChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onStop?: () => void;
  onVoiceTranscribed?: (text: string) => void;
  // Hands-free Siri-style voice conversation mode
  voiceLoopState?: VoiceLoopState;
  voiceTranscript?: string;
  voiceAudioLevel?: number;
  onStartVoiceLoop?: (listen: ListenMode) => Promise<boolean>;
  onStopVoiceLoop?: () => void;
  isLocalTTS?: boolean;
  /** Where the hands-free loop sends the user's audio, e.g. "Whisper on this device". */
  listenLabel?: string;
  /** Why the hands-free loop stopped (state "error"). */
  voiceLoopError?: string | null;
  /** "natural" when the opt-in KittenTTS voice is speaking. */
  speechEngine?: "natural" | "browser";
  /** Why the natural voice did not speak this reply. */
  voiceNote?: string | null;
  /** Why the microphone did not start in voice mode (state "error"). */
  micIssue?: MicIssue | null;
  /** Asks the browser for the microphone again. Must run from a click. Resolves true when listening started. */
  onRetryMic?: () => Promise<boolean>;
}

type VoicePhase = "idle" | "downloading" | "listening" | "transcribing";

const LEVEL_BARS = 14;

export const ChatInput: React.FC<ChatInputProps> = ({
  inputValue,
  isReady,
  isLoading,
  onInputChange,
  onSubmit,
  onStop,
  onVoiceTranscribed,
  voiceLoopState = "idle",
  voiceTranscript = "",
  voiceAudioLevel = 0,
  onStartVoiceLoop,
  onStopVoiceLoop,
  isLocalTTS = true,
  listenLabel = "",
  voiceLoopError = null,
  speechEngine = "browser",
  voiceNote = null,
  micIssue = null,
  onRetryMic,
}) => {
  const [isContextDismissed, setIsContextDismissed] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [onDevice, setOnDevice] = useState(false);
  const [hasWebGPU, setHasWebGPU] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => Array(LEVEL_BARS).fill(0));
  const [downloadPct, setDownloadPct] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceEngineRef = useRef<VoiceEngine | null>(null);

  useEffect(() => {
    VoiceEngine.hasWebGPU().then(setHasWebGPU);
  }, []);

  // One engine for the lifetime of the input. The voice mode is switched on it, so a preloaded Whisper model survives.
  useEffect(() => {
    voiceEngineRef.current = new VoiceEngine({
      outputMode: "agent_command",
      useWhisperWebGPU: false,
      onStateChange: (state, details) => {
        if (state === "listening") setPhase("listening");
        else if (state === "transcribing" || state === "polishing") setPhase("transcribing");
        else setPhase("idle");
        setVoiceError(state === "error" ? details || "Voice input failed" : null);
      },
      onAudioLevel: (lvl) => setLevels((prev) => [...prev.slice(1), Math.min(1, lvl)]),
      onInterimTranscript: (text) => onInputChange(text),
      onFinalTranscript: (_raw, polished) => {
        if (polished) {
          onInputChange(polished);
          onVoiceTranscribed?.(polished);
        }
      },
    });
    return () => {
      voiceEngineRef.current?.cancelRecording();
    };
  }, [onInputChange, onVoiceTranscribed]);

  // Recording timer
  useEffect(() => {
    if (phase !== "listening") return;
    setElapsed(0);
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(id);
  }, [phase]);

  const whisper = MODEL_REGISTRY["whisper-base"];
  const voice = MODEL_REGISTRY["kokoro-tts"];

  /**
   * Asks how to listen ("voice:mode", rememberable) and, for "On this device", grants and loads Whisper.
   * Returns null when the user cancels or the model cannot load. Shared by dictation and the hands-free loop.
   */
  const chooseListenMode = async (speaks = false): Promise<ListenMode | null> => {
    const engine = voiceEngineRef.current;
    if (!engine) return null;
    // Hands-free also speaks: it brings the natural voice, unless the user turned that off.
    const bringVoice = speaks && (await voiceModeWantsNaturalVoice());
    const missingMB = (hasModelConsent("whisper-base") ? 0 : whisper.sizeMB) + (bringVoice && !hasModelConsent("kokoro-tts") ? voice.sizeMB : 0);
    setVoiceError(null);
    const request = () =>
      ask({
        kind: "choose",
        scope: "voice:mode",
        title: "How should I listen?",
        body: "Choose how your voice becomes text. You can change this later under Permissions in the ••• menu.",
        options: [
          {
            id: "on-device",
            label: "On this device",
            badge: missingMB ? formatSize(missingMB) : "Downloaded",
            description: `Private: audio never leaves your browser. One-time download of ${whisper.name}${bringVoice ? ` and the natural voice ${voice.name}` : ""}.`,
            disabled: !hasWebGPU,
            disabledReason: "Needs WebGPU, which this browser doesn't have.",
          },
          {
            id: "browser",
            label: "Browser speech",
            badge: "No download",
            description: "Uses your browser's speech service. Audio is sent to Google to be transcribed.",
          },
        ],
        defaultId: hasWebGPU ? "on-device" : "browser",
        confirmLabel: "Start",
        denyLabel: "Cancel",
        rememberable: true,
      });

    // A remembered "On this device" does not cover a model that came later. Ask again, so its size is shown before a download.
    if (getStored("voice:mode")?.choice === "on-device" && missingMB) resetDecision("voice:mode");
    let res = await request();
    if (res.decision === "deny") return null;
    if (res.choice === "on-device" && !hasWebGPU) {
      // A remembered on-device choice can't work in this browser: forget it and ask again.
      resetDecision("voice:mode");
      res = await request();
      if (res.decision === "deny") return null;
    }

    const useOnDevice = res.choice === "on-device";
    if (useOnDevice && !hasModelConsent("whisper-base")) {
      // Picking "On this device" in the prompt, with its size shown, is the download consent.
      grantModel("whisper-base", res.decision === "always" ? "always" : "once", `${whisper.name} download (voice)`);
    }
    if (useOnDevice && bringVoice && !hasModelConsent("kokoro-tts")) {
      grantModel("kokoro-tts", res.decision === "always" ? "always" : "once", `${voice.name} download (voice)`);
    }
    setOnDevice(useOnDevice);
    engine.setUseWhisperWebGPU(useOnDevice);

    if (useOnDevice) {
      setPhase("downloading");
      setDownloadPct(0);
      try {
        const done = { whisper: 0, voice: 0 };
        const show = (part: keyof typeof done, f: number) => {
          done[part] = f;
          const total = whisper.sizeMB + (bringVoice ? voice.sizeMB : 0);
          setDownloadPct(Math.round((100 * (done.whisper * whisper.sizeMB + (bringVoice ? done.voice * voice.sizeMB : 0))) / total));
        };
        // Wait for both, so the first reply already has the natural voice. Listening works without it.
        const spoken = bringVoice
          ? loadNaturalVoice((f) => show("voice", f)).catch((e) =>
              setVoiceError(`The natural voice did not load (${e instanceof Error ? e.message : String(e)}). Your browser's voice speaks.`),
            )
          : null;
        await engine.preloadWhisper((f) => show("whisper", f));
        await spoken;
      } catch (e) {
        setPhase("idle");
        setVoiceError(`Couldn't load the voice model: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
      setPhase("idle");
    }
    return useOnDevice ? "whisper" : "browser";
  };

  const startVoice = async (): Promise<void> => {
    const mode = await chooseListenMode();
    if (!mode || !voiceEngineRef.current) return;
    setLevels(Array(LEVEL_BARS).fill(0));
    await voiceEngineRef.current.startRecording();
  };

  /** Hands-free loop: the same listening choice as dictation, so on-device Whisper is offered before any audio leaves. */
  const startVoiceLoop = async (): Promise<void> => {
    if (!onStartVoiceLoop) return;
    const mode = await chooseListenMode(true);
    if (mode) await onStartVoiceLoop(mode);
  };

  const finishVoice = async () => {
    await voiceEngineRef.current?.stopRecording();
  };

  const cancelVoice = () => {
    voiceEngineRef.current?.cancelRecording();
    setPhase("idle");
  };

  const hasInput = inputValue.trim().length > 0;
  const voiceActive = phase !== "idle";

  const getContextLabel = (): string => {
    if (typeof window === "undefined") return "/";
    const path = window.location.pathname;
    if (path && path !== "/") return path;
    return window.location.hostname.replace(/^www\./, "");
  };
  const contextLabel = getContextLabel();

  const timer = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const providerLabel = onDevice ? "On-device" : "Google speech";
  const statusText =
    phase === "downloading"
      ? `Downloading voice model… ${downloadPct}%`
      : phase === "transcribing"
        ? "Turning speech into text…"
        : `${timer} · ${providerLabel}`;

  return (
    <div className="px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[var(--g4-bg-panel)] border-t border-[var(--g4-border)] shrink-0">
      {voiceError && (
        <div
          role="alert"
          className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[12px] flex items-center justify-between gap-2"
        >
          <span>{voiceError}</span>
          <button
            type="button"
            onClick={() => setVoiceError(null)}
            className="text-amber-300 hover:text-white cursor-pointer"
            aria-label="Dismiss"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {!isContextDismissed && contextLabel && !voiceActive && (
        <div className="eo-short-hide flex items-center mb-2 px-0.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[12px] text-gray-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="truncate max-w-[180px] font-semibold">{contextLabel}</span>
            <button
              type="button"
              onClick={() => setIsContextDismissed(true)}
              className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-gray-400 hover:text-white cursor-pointer ml-0.5"
              title="Dismiss context tag"
              aria-label="Dismiss context tag"
            >
              <X size={10} />
            </button>
          </div>
        </div>
      )}

      {voiceLoopState !== "idle" ? (
        <>
        <div className="flex items-center gap-2 p-2 sm:p-2.5 rounded-2xl bg-[#090d18] border-2 border-[var(--eo-accent,#a5b4fc)]/50 shadow-lg shadow-[var(--eo-accent,#a5b4fc)]/10 transition-all">
          <button
            type="button"
            onClick={onStopVoiceLoop}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
            title="Exit voice mode"
            aria-label="Exit voice mode"
          >
            <X size={16} />
          </button>

          <div className="flex-1 min-w-0 flex items-center gap-2.5 px-1">
            {voiceLoopState === "listening" && (
              <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((idx) => {
                  const h = Math.max(4, Math.round((voiceAudioLevel || 0.1) * 22 * (idx % 2 === 0 ? 1 : 0.7)));
                  return (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-[var(--eo-accent,#a5b4fc)] transition-all duration-75"
                      style={{ height: `${h}px` }}
                    />
                  );
                })}
              </div>
            )}

            {voiceLoopState === "thinking" && (
              <div className="w-2.5 h-2.5 rounded-full bg-[var(--eo-accent,#a5b4fc)] animate-ping shrink-0" />
            )}

            {voiceLoopState === "speaking" && (
              <div className="flex items-center gap-1 shrink-0 text-emerald-400">
                <Volume2 size={16} className="animate-pulse" />
              </div>
            )}

            <div className="flex-1 min-w-0 flex flex-col">
              <span className="text-[13px] font-medium text-white truncate">
                {voiceLoopState === "listening"
                  ? voiceTranscript || "Listening… speak naturally"
                  : voiceLoopState === "thinking"
                  ? "Thinking & grounding actions…"
                  : voiceLoopState === "error"
                  ? voiceLoopError || "Voice mode stopped. Close it and tap the mic to try again."
                  : "Speaking response…"}
              </span>
              <div className="text-[10px] text-gray-400 flex items-center gap-1.5 truncate">
                {listenLabel && (
                  <>
                    <span data-testid="voice-listen-label" className={listenLabel.includes("Google") ? "text-amber-300" : "text-emerald-400"}>
                      {listenLabel}
                    </span>
                    <span>•</span>
                  </>
                )}
                <span>Auto-sends on silence</span>
                <span>•</span>
                <span>Say "stop" to exit</span>
                {voiceLoopState === "speaking" && (
                  <>
                    <span>•</span>
                    <span className="text-emerald-400 font-medium">
                      {speechEngine === "natural" ? "Natural voice (on-device)" : isLocalTTS ? "100% On-Device Voice" : "Speech Synthesis"}
                    </span>
                  </>
                )}
                {voiceNote && (
                  <span data-testid="voice-note" role="status" className="text-amber-300 truncate" title={voiceNote}>
                    • {voiceNote}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
        {voiceLoopState === "error" && micIssue && (
          <MicHelp issue={micIssue} onRetry={onRetryMic} onTypeInstead={onStopVoiceLoop} />
        )}
        </>
      ) : voiceActive ? (
        <div className="g4-voice-bar" role="group" aria-label="Voice input">
          <button type="button" onClick={cancelVoice} className="g4-voice-btn" aria-label="Cancel voice input" title="Cancel">
            <X size={18} />
          </button>
          <div className="flex-1 min-w-0 flex items-center gap-3">
            <div className="g4-voice-level" aria-hidden="true">
              {levels.map((l, i) => (
                <span key={i} style={{ height: `${phase === "listening" ? 4 + Math.round(l * 20) : 4}px` }} />
              ))}
            </div>
            <span className="text-[13px] text-gray-200 truncate" aria-live="polite">
              {statusText}
            </span>
          </div>
          <button
            type="button"
            onClick={finishVoice}
            disabled={phase !== "listening"}
            className="g4-voice-btn g4-voice-btn-done"
            aria-label="Finish and use this text"
            title="Done"
          >
            <Check size={18} />
          </button>
        </div>
      ) : (
        <form
          onSubmit={onSubmit}
          className="flex items-center gap-2 p-1.5 sm:p-2 rounded-2xl bg-[#090d18] border-2 border-white/15 focus-within:border-[var(--eo-accent,#a5b4fc)] transition-all"
        >
          <div className="flex-1 flex items-center px-2 py-0.5 min-w-0">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder={isReady ? "Ask about anything, or tap the mic to talk" : "Starting up…"}
              disabled={!isReady}
              style={{
                backgroundColor: "transparent",
                color: "#f8fafc",
                border: "none",
                outline: "none",
                boxShadow: "none",
                WebkitAppearance: "none",
              }}
              className="w-full bg-transparent text-white placeholder-gray-400 py-2 text-[16px] leading-[1.5] focus:outline-none disabled:opacity-50 min-w-0 font-medium"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (onStartVoiceLoop) {
                void startVoiceLoop();
              } else {
                void startVoice();
              }
            }}
            disabled={!isReady || isLoading}
            className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-all shrink-0 g4-mic-btn cursor-pointer hover:bg-white/10 active:scale-95"
            title="Hands-free Siri-style voice conversation"
            aria-label="Start voice conversation"
          >
            <Mic size={19} className="text-gray-200" />
          </button>

          {isLoading ? (
            <button
              type="button"
              onClick={onStop}
              className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] rounded-xl bg-white/20 hover:bg-white/30 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0 active:scale-95"
              title="Stop generation"
              aria-label="Stop generation"
            >
              <Square size={14} className="fill-current text-gray-100" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!isReady || !hasInput}
              className={`w-[44px] h-[44px] min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-all shrink-0 ${
                hasInput ? "neo-btn-send-active" : "g4-send-btn-disabled"
              }`}
              title="Send"
              aria-label="Send message"
            >
              <ArrowUp size={20} className={hasInput ? "stroke-[3] text-[#0b1020]" : "text-gray-500"} />
            </button>
          )}
        </form>
      )}
    </div>
  );
};

/**
 * Shown under the voice bar when the microphone did not start. A page cannot reopen the browser's permission prompt
 * after the user chose "Block" (micPermission.ts), so for that case it shows the steps for this browser and voice mode
 * resumes by itself when the setting changes.
 */
const MicHelp: React.FC<{ issue: MicIssue; onRetry?: () => Promise<boolean>; onTypeInstead?: () => void }> = ({ issue, onRetry, onTypeInstead }) => {
  const [busy, setBusy] = useState(false);
  // The browser answered at once without showing a prompt (it stopped asking after earlier refusals).
  const [noPrompt, setNoPrompt] = useState(false);
  // The user pressed the button and the browser still refused: say so, otherwise the press looks like nothing happened.
  const [refused, setRefused] = useState(false);
  const [copied, setCopied] = useState(false);
  const settingsAddress = siteSettingsAddress();
  const showSteps = issue.kind === "blocked" || noPrompt;
  const steps = issue.steps ?? blockedSteps();
  const retry = async () => {
    if (!onRetry || busy) return;
    setBusy(true);
    const t0 = performance.now();
    const ok = await onRetry();
    setBusy(false);
    setRefused(!ok);
    // A real prompt takes the user longer than this to answer.
    if (!ok && performance.now() - t0 < 400) setNoPrompt(true);
  };
  // One label in every state: the button asks the browser for the microphone again. If the browser shows its prompt,
  // the user answers it. If the site is blocked, the browser refuses at once and the panel says so.
  const primary = "Ask for microphone permission";
  return (
    <div data-testid="mic-help" role="alert" className="mt-2 p-3 rounded-2xl bg-[#090d18] border border-white/10 text-[13px] leading-snug text-gray-200 space-y-2">
      {showSteps ? (
        <>
          <p className="text-white font-medium">
            {issue.kind === "blocked" ? "The microphone is blocked for this site." : "Your browser did not show a prompt."} A page cannot ask
            again, so allow it in your browser:
          </p>
          <ol data-testid="mic-steps" className="list-decimal pl-5 space-y-0.5">
            {steps.map((st) => (
              <li key={st}>{st}</li>
            ))}
          </ol>
          {settingsAddress && (
            <div className="flex flex-wrap items-center gap-2">
              <code data-testid="mic-settings-address" className="px-2 py-1 rounded bg-white/5 text-[12px] break-all select-all">{settingsAddress}</code>
              <button
                type="button"
                className="g4-perm-btn g4-perm-btn-inline"
                onClick={() => {
                  void navigator.clipboard?.writeText(settingsAddress).then(() => setCopied(true), () => undefined);
                }}
              >
                {copied ? "Copied. Paste it in the address bar" : "Copy settings address"}
              </button>
            </div>
          )}
          <p className="text-gray-400">Voice mode starts again by itself when the microphone is allowed.</p>
        </>
      ) : issue.kind === "ask" ? (
        <p>Your browser will ask for the microphone. Choose "Allow". Audio is used only while voice mode is on.</p>
      ) : (
        <p>{issue.message}</p>
      )}
      {refused && !busy && (
        <p data-testid="mic-still-blocked" role="status" className="text-amber-300">
          Still blocked: your browser refused again.{showSteps ? ' Set Microphone to "Allow" in your browser and this closes by itself. If you choose "Ask", press the button again.' : " Change the setting first."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {onRetry && issue.kind !== "insecure" && (
          <button type="button" onClick={retry} disabled={busy} className="g4-perm-btn g4-perm-btn-primary g4-perm-btn-inline">
            <Mic size={14} /> {busy ? "Waiting for your browser…" : primary}
          </button>
        )}
        {onTypeInstead && (
          <button type="button" onClick={onTypeInstead} className="g4-perm-btn g4-perm-btn-inline">
            Type instead
          </button>
        )}
      </div>
    </div>
  );
};
