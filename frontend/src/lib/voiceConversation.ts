/**
 * Hands-Free Siri-Style Voice Conversation Loop & Speech Synthesis (TTS)
 *
 * Implements continuous conversational voice mode (TASK-135 / Siri-style loop):
 * 1. End-of-Speech Auto-Send:
 *    - Automatically sends the query after user finishes speaking (~800ms silence detection).
 *    - Listening is either on-device Whisper (setListenMode "whisper": an energy gate on the mic finds the end of
 *      speech, then whisperAsr.ts transcribes the segment) or the browser's SpeechRecognition ("browser": Chrome
 *      sends the audio to Google). The voice bar shows which one is used (getListenLabel()).
 * 2. Agent Spoken Replies (TTS):
 *    - Speaks assistant responses using on-device `window.speechSynthesis`.
 *    - Prefers `voice.localService === true` (100% on-device private speech synthesis).
 *    - Strips markdown formatting, code fences, and links for natural spoken delivery.
 * 3. Barge-In Interruption:
 *    - If user starts speaking while the assistant is talking, immediately cancels TTS
 *      and re-engages the microphone.
 * 4. Continuous Conversation Loop:
 *    - Listening -> Auto-Send -> Thinking -> Speaking -> Listening.
 *    - Can be stopped at any time by saying "stop" or clicking the ✕ button.
 *    - "Stop listening" turns the microphone off at once. "I don't need you" asks if the chat should close (closeRequest.ts).
 *
 * Follows Rule §7: Never pretends a cloud voice is on-device; localService flag is checked and surfaced.
 *
 * Opt-in "Natural voice" (tts/naturalVoice.ts, KittenTTS 2 nano on WebGPU): used only when the user turned it on.
 * When it cannot speak a reply (not loaded, error, or a word it cannot say), the browser voice speaks it and
 * onSpeechNote says why.
 */

import { transcribe } from "./whisperAsr.ts";
import { closeRequest } from "./closeRequest.ts";
import { classifyMicError, watchMicPermission, type MicIssue } from "./micPermission.ts";
import { loadSpeechDetector, SpeechDetector } from "./speechDetector.ts";
import { captureMic, type MicCapture } from "./micCapture.ts";
import { TurnGate } from "./turnGate.ts";
import { resampleTo16kHz } from "./whisperAsr.ts";
import { MissingWordsError, getNaturalVoiceState, naturalVoiceOn, speakNatural, stopNaturalSpeech } from "./tts/naturalVoice.ts";

/** Stage marks for the latency of one turn. Read them with voiceTimeline(). They hold no text. */
function mark(name: string): void {
  try {
    if (typeof performance !== "undefined") performance.mark(name);
  } catch {}
}

/** Time of each stage mark since the last "voice:speech-end", in ms. Empty if there is none. */
export function voiceTimeline(): Array<{ name: string; ms: number }> {
  if (typeof performance === "undefined") return [];
  const marks = performance.getEntriesByType("mark").filter((m) => m.name.startsWith("voice:"));
  // Entries are in time order. Cut by position, so marks made in the same millisecond keep their order.
  const at = marks.map((m) => m.name).lastIndexOf("voice:speech-end");
  if (at < 0) return [];
  const t0 = marks[at].startTime;
  return marks.slice(at).map((m) => ({ name: m.name, ms: Math.round(m.startTime - t0) }));
}

/** Which voice spoke the last reply. */
export type SpeechEngine = "natural" | "browser";

export type VoiceLoopState = "idle" | "listening" | "thinking" | "speaking" | "error";
export type ListenMode = "whisper" | "browser";

/** Fallback only, when the speech detector does not load. Mic level (0..1) above which a frame counts as speech. */
const SPEECH_LEVEL = 0.12;
/** Silence after speech that ends a Whisper segment (the same pause as the browser path's auto-send). */
const END_SILENCE_MS = 850;
/** Speech shorter than this is a click or a cough: dropped without a transcription. */
const MIN_SPEECH_MS = 300;
/** Audio kept from before the level crossed SPEECH_LEVEL, so the first syllable is not cut. */
const PRE_ROLL_MS = 300;
/** Audio kept while nobody speaks, so the first words are not cut: the detector needs up to 160 ms to be sure. */
const RING_MS = 600;
/** Whisper's usual output for silence or noise. Such a transcript is dropped, not sent. */
const BLANK_TRANSCRIPTS = /^(\[.*\]|\(.*\)|you\.?|thank you\.?|thanks for watching!?|\.+)$/i;

export interface VoiceConversationConfig {
  onStateChange?: (state: VoiceLoopState, details?: string) => void;
  onAudioLevel?: (level: number) => void;
  onInterimTranscript?: (text: string) => void;
  onUserSpoke?: (finalQuery: string) => Promise<string | void>; // Triggered on auto-send; returns assistant response
  /** The microphone is off now, because the user said `text` ("stop listening"). The chat then asks if it should close. */
  onMicOffPhrase?: (text: string) => void;
  /** True while the chat waits for the answer to "Do you want to close this chat?". Then "stop" and "cancel" are answers. */
  isAskingToClose?: () => boolean;
  /** Why the natural voice did not speak a reply (the browser voice spoke it instead). */
  onSpeechNote?: (note: string) => void;
}

export class VoiceConversationManager {
  private state: VoiceLoopState = "idle";
  private config: VoiceConversationConfig;

  private recognition: any = null;
  private silenceTimer: any = null;
  private currentTranscript: string = "";
  private isLoopActive: boolean = false;

  // Audio level monitoring
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private animFrameId: number | null = null;

  // Speech Synthesis
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private isVoiceLocal: boolean = false;
  private lastEngine: SpeechEngine = "browser";
  private naturalActive = false;
  /** Increments on every natural speak() and on cancel; an older call that sees a newer value was stopped or replaced. */
  private naturalToken = 0;
  private loadingNoted = false;
  /** Resolves when a short line from acknowledge() has finished. A later speak() waits for it, so the two do not cut each other. */
  private ackDone: Promise<void> | null = null;
  /** Set while askSpoken() waits. The next transcript answers the question and is not sent as a new request. */
  private answerWaiter: ((text: string | null) => void) | null = null;

  private listenMode: ListenMode = "browser";
  // Whisper listening: PCM from the mic while listening, and the end-of-speech gate.
  private recorder: MicCapture | null = null;
  private pcm: Float32Array[] = [];
  private speechStartAt = 0;
  private lastVoiceAt = 0;
  private transcribing = false;
  /** Speech detection for Whisper mode. Null in browser mode, and when the detector did not load (then the mic level decides). */
  private detector: SpeechDetector | null = null;
  private detectorNote: string | null = null;
  private readonly gate = new TurnGate({
    transcribe: () => transcribe(this.copyPcm(), this.audioContext?.sampleRate || 48000).then((t) => (BLANK_TRANSCRIPTS.test(t) ? "" : t)),
    onWords: (text) => {
      mark("voice:words");
      this.config.onInterimTranscript?.(text);
    },
    onTurn: (text, endedAt) => {
      try {
        performance.mark("voice:speech-end", { startTime: endedAt });
        performance.mark("voice:silence-gate");
      } catch {}
      this.pcm = [];
      void this.sendTranscript(text);
    },
    onDrop: () => this.config.onInterimTranscript?.(""),
    onError: (e) => this.setState("error", `On-device transcription failed: ${e instanceof Error ? e.message : String(e)}`),
  });
  /** Why the microphone did not start, with what the user can do (micPermission.ts). Null when the mic works. */
  private micIssue: MicIssue | null = null;
  private unwatchMic: (() => void) | null = null;

  constructor(config: VoiceConversationConfig = {}) {
    this.config = config;
    this.initVoices();
  }

  public updateConfig(newConfig: Partial<VoiceConversationConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  public getState(): VoiceLoopState {
    return this.state;
  }

  public isRunning(): boolean {
    return this.isLoopActive;
  }

  public isLocalTTS(): boolean {
    return this.lastEngine === "natural" || this.isVoiceLocal;
  }

  /** "natural" when the opt-in KittenTTS voice spoke (or is speaking) the last reply, else "browser". */
  public getSpeechEngine(): SpeechEngine {
    return this.lastEngine;
  }

  /** Why the microphone did not start, or null. The voice bar shows its message and a way to fix it. */
  public getMicIssue(): MicIssue | null {
    return this.micIssue;
  }

  /**
   * Ask for the microphone again. Call it from a click: when the browser has no stored decision, the click opens the
   * browser's own permission prompt. When the user blocked the site, the browser does not ask again (micPermission.ts).
   * Returns true when listening started.
   */
  public async retryMicrophone(): Promise<boolean> {
    if (!this.isLoopActive) return false;
    this.stopWatchingMic();
    this.cleanupAudioAnalysis();
    await this.setupMicrophoneAnalysis();
    if (this.micIssue) {
      this.failMic();
      return false;
    }
    this.startListening();
    return true;
  }

  /** Shows the mic problem and, for a permission problem, resumes by itself when the permission becomes "granted". */
  private failMic(): void {
    const issue = this.micIssue ?? { kind: "other" as const, message: "The microphone did not start." };
    this.micIssue = issue;
    this.setState("error", issue.message);
    if ((issue.kind === "ask" || issue.kind === "blocked") && !this.unwatchMic) {
      // Placeholder until the watcher is set up; stopWatchingMic() replaces it, and then the new watcher is stopped.
      const pending = () => undefined;
      this.unwatchMic = pending;
      void watchMicPermission(() => {
        this.unwatchMic = null;
        if (this.isLoopActive && this.state === "error" && this.micIssue) void this.retryMicrophone();
      }).then((stop) => {
        if (this.unwatchMic === pending) this.unwatchMic = stop;
        else stop();
      });
    }
  }

  private stopWatchingMic(): void {
    this.unwatchMic?.();
    this.unwatchMic = null;
  }

  /** Choose how the loop listens. Call before startLoop(). */
  public setListenMode(mode: ListenMode): void {
    this.listenMode = mode;
  }

  /** Plain label for the voice bar: where the user's audio goes. */
  public getListenLabel(): string {
    return this.listenMode === "whisper" ? "Whisper on this device" : "Browser speech (sent to Google)";
  }

  private setState(state: VoiceLoopState, details?: string) {
    this.state = state;
    if (this.config.onStateChange) {
      this.config.onStateChange(state, details);
    }
  }

  private initVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const pickBestVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return;

      // Prefer local on-device English voices
      const localEn = voices.find((v) => v.lang.startsWith("en") && (v as any).localService === true);
      const anyEn = voices.find((v) => v.lang.startsWith("en"));

      this.preferredVoice = localEn || anyEn || voices[0] || null;
      this.isVoiceLocal = Boolean((this.preferredVoice as any)?.localService);
    };

    pickBestVoice();
    window.speechSynthesis.onvoiceschanged = pickBestVoice;
  }

  /**
   * Start hands-free continuous voice conversation loop
   */
  public async startLoop(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    this.isLoopActive = true;
    this.currentTranscript = "";

    await this.setupMicrophoneAnalysis();
    // A missing or refused mic stops both listen modes (Web Speech needs the same permission), so say so now.
    if (this.micIssue) {
      this.failMic();
      return true;
    }
    this.startListening();
    return true;
  }

  /**
   * Stop voice conversation loop
   */
  public stopLoop(): void {
    this.isLoopActive = false;
    this.resolveAnswer(null);
    this.stopWatchingMic();
    this.micIssue = null;
    this.clearSilenceTimer();
    this.cancelSpeaking();

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    this.cleanupAudioAnalysis();
    this.setState("idle");
  }

  // ---------------------------------------------------------------------------
  // Speech Recognition & Silence Auto-Send
  // ---------------------------------------------------------------------------

  private startListening(interrupted = false) {
    if (!this.isLoopActive) return;
    this.clearSilenceTimer();
    this.currentTranscript = "";
    this.setState("listening");

    if (this.listenMode === "whisper") {
      // The mic analysis loop (setupMicrophoneAnalysis) records PCM and ends the segment on silence (whisperGate).
      // With the speech detector, the last moment of audio stays: the user may have started to speak already.
      if (this.detector) {
        if (!interrupted) this.gate.reset();
      } else {
        this.pcm = [];
        if (this.detectorNote) this.config.onSpeechNote?.(this.detectorNote);
      }
      this.speechStartAt = 0;
      this.lastVoiceAt = 0;
      if (!this.recorder) this.failMic();
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      this.setState("error", "Web Speech API not supported in this browser.");
      return;
    }

    try {
      this.recognition = new SpeechRecognition();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = "en-US";

      this.recognition.onresult = (event: any) => {
        let interim = "";
        let finalChunk = "";

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalChunk += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }

        const candidate = (this.currentTranscript + " " + finalChunk + " " + interim).trim();

        if (this.config.onInterimTranscript) {
          this.config.onInterimTranscript(candidate);
        }

        if (candidate.length > 0) {
          // Reset silence timer on every spoken word
          this.resetSilenceTimer(candidate);
        }
      };

      this.recognition.onerror = (event: any) => {
        if (event.error === "no-speech") {
          // Continue listening
          return;
        }
        if (event.error === "aborted") return;
        if (event.error === "not-allowed" || event.error === "audio-capture") {
          void classifyMicError(event.error).then((issue) => {
            if (!this.isLoopActive) return;
            this.micIssue = issue;
            this.failMic();
          });
          return;
        }
        console.warn("[VoiceConversation] Speech recognition error:", event.error);
      };

      this.recognition.onend = () => {
        // If loop is active and not thinking or speaking, restart listening
        if (this.isLoopActive && this.state === "listening") {
          try {
            this.recognition?.start();
          } catch {}
        }
      };

      this.recognition.start();
    } catch (err: any) {
      this.setState("error", `Could not start speech recognition: ${err.message}`);
    }
  }

  private resetSilenceTimer(textToSubmit: string) {
    this.clearSilenceTimer();

    // After 800ms of user silence, automatically submit query (Siri behavior)
    this.silenceTimer = setTimeout(async () => {
      if (!this.isLoopActive) return;
      const clean = textToSubmit.trim();
      if (!clean) return;

      if (this.stoppedBy(clean)) return;

      await this.handleAutoSend(clean);
    }, 850);
  }

  private clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  /** Called every animation frame: in Whisper mode, starts and ends a speech segment by mic level. */
  private whisperGate(level: number) {
    if (this.listenMode !== "whisper" || this.state !== "listening" || this.transcribing) return;
    const now = performance.now();
    if (level > SPEECH_LEVEL) {
      if (!this.speechStartAt) this.speechStartAt = now;
      this.lastVoiceAt = now;
      return;
    }
    if (this.speechStartAt && now - this.lastVoiceAt > END_SILENCE_MS) {
      const spokeMs = this.lastVoiceAt - this.speechStartAt;
      // The user stopped talking at lastVoiceAt. The gate fires END_SILENCE_MS later.
      try {
        performance.mark("voice:speech-end", { startTime: this.lastVoiceAt });
        performance.mark("voice:silence-gate");
      } catch {}
      const audio = this.takePcm();
      this.speechStartAt = 0;
      this.lastVoiceAt = 0;
      if (spokeMs < MIN_SPEECH_MS) return;
      void this.finishWhisperSegment(audio);
    }
  }

  private copyPcm(): Float32Array {
    const keep = this.pcm;
    const out = this.takePcm();
    this.pcm = keep;
    return out;
  }

  private takePcm(): Float32Array {
    const out = new Float32Array(this.pcm.reduce((a, c) => a + c.length, 0));
    let o = 0;
    for (const c of this.pcm) {
      out.set(c, o);
      o += c.length;
    }
    this.pcm = [];
    return out;
  }

  private async finishWhisperSegment(audio: Float32Array) {
    this.transcribing = true;
    this.setState("thinking", "Transcribing on this device");
    this.config.onInterimTranscript?.("Transcribing on this device…");
    let text = "";
    try {
      text = await transcribe(audio, this.audioContext?.sampleRate || 48000);
    } catch (err: any) {
      this.transcribing = false;
      this.setState("error", `On-device transcription failed: ${err?.message || err}`);
      return;
    }
    this.transcribing = false;
    if (!this.isLoopActive) return;
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean || BLANK_TRANSCRIPTS.test(clean)) {
      this.config.onInterimTranscript?.("");
      this.startListening();
      return;
    }
    await this.sendTranscript(clean);
  }

  private async sendTranscript(clean: string) {
    this.config.onInterimTranscript?.(clean);
    if (this.stoppedBy(clean)) return;
    await this.handleAutoSend(clean);
  }

  /** "Stop", "cancel" and "exit" end voice mode. "Stop listening" also makes the chat ask if it should close. True when the mic is off now. */
  private stoppedBy(text: string): boolean {
    if (this.config.isAskingToClose?.()) return false;
    if (/^(stop|cancel|exit)[.!]?$/i.test(text)) {
      this.stopLoop();
      return true;
    }
    const kind = closeRequest(text);
    // "I don't need you" goes to the chat, which asks aloud. While another question is open, its answer would be lost, so stop here.
    if (kind !== "mic" && !(kind && this.answerWaiter)) return false;
    this.stopLoop();
    this.config.onMicOffPhrase?.(text);
    return true;
  }

  private async handleAutoSend(query: string) {
    mark("voice:transcribed");
    // A question from askSpoken() is waiting: this transcript is the answer, not a new request.
    if (this.answerWaiter) {
      if (this.recognition) {
        try {
          this.recognition.stop();
        } catch {}
      }
      this.setState("thinking");
      this.resolveAnswer(query);
      return;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
    }

    this.setState("thinking");

    try {
      let assistantReplyText: string | void = undefined;
      if (this.config.onUserSpoke) {
        assistantReplyText = await this.config.onUserSpoke(query);
      }
      mark("voice:reply-ready");

      if (this.isLoopActive) {
        if (typeof assistantReplyText === "string" && assistantReplyText.trim()) {
          await this.speak(assistantReplyText);
        } else {
          // If no reply text returned or empty, resume listening
          this.startListening();
        }
      }
    } catch (err: any) {
      this.setState("error", `Error processing response: ${err.message}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Speech Synthesis (TTS) & Barge-In
  // ---------------------------------------------------------------------------

  /**
   * Speak a response aloud with barge-in interruption capability
   */
  public async speak(text: string): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      if (this.isLoopActive) this.startListening();
      return;
    }

    // Let a short line from acknowledge() finish first. It is at most one sentence.
    if (this.ackDone) await this.ackDone;
    this.cancelSpeaking();
    this.setState("speaking");

    const cleanText = this.sanitizeTextForSpeech(text);
    if (!cleanText) {
      if (this.isLoopActive) this.startListening();
      return;
    }

    // A natural voice that is still downloading must not hold a reply back (the high quality voice is a large download):
    // the browser voice speaks until it is ready, and the user is told once.
    const nvLoading = naturalVoiceOn() && getNaturalVoiceState().status === "loading";
    if (!nvLoading) this.loadingNoted = false;
    else if (!this.loadingNoted) {
      this.loadingNoted = true;
      this.config.onSpeechNote?.("The natural voice is still downloading. Your browser's voice speaks until it is ready.");
    }
    if (naturalVoiceOn() && !nvLoading) {
      const token = ++this.naturalToken;
      this.naturalActive = true;
      this.lastEngine = "natural";
      try {
        mark("voice:speak-called");
        await speakNatural(cleanText, 1.05, () => mark("voice:audio-start"));
        // cancelSpeaking() (barge-in or stop) or a newer speak() ran during playback.
        const stopped = token !== this.naturalToken;
        if (stopped) return;
        this.naturalActive = false;
        if (stopped) return;
        // Same hand-back as the browser voice's onend below.
        if (this.isLoopActive) {
          setTimeout(() => {
            if (this.isLoopActive && this.state !== "listening") this.startListening();
          }, 300);
        } else {
          this.setState("idle");
        }
        return;
      } catch (err) {
        const stopped = token !== this.naturalToken;
        if (stopped) return;
        this.naturalActive = false;
        if (this.state !== "speaking") return; // the user stopped speech while the model was loading
        const why = err instanceof MissingWordsError ? `it cannot say "${err.words.join('", "')}"` : err instanceof Error ? err.message : String(err);
        this.config.onSpeechNote?.(`Natural voice did not speak this reply (${why}). Your browser's voice spoke it.`);
      }
    }
    this.lastEngine = "browser";

    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      this.currentUtterance = utterance;

      if (this.preferredVoice) {
        utterance.voice = this.preferredVoice;
      }
      utterance.rate = 1.05; // Slightly conversational pace
      utterance.onstart = () => mark("voice:audio-start");
      utterance.pitch = 1.0;

      utterance.onend = () => {
        this.currentUtterance = null;
        resolve();
        // Conversation loop: automatically resume listening after speaking
        if (this.isLoopActive) {
          setTimeout(() => {
            if (this.isLoopActive && this.state !== "listening") {
              this.startListening();
            }
          }, 300);
        } else {
          this.setState("idle");
        }
      };

      utterance.onerror = (e) => {
        console.warn("[VoiceConversation] TTS error:", e);
        this.currentUtterance = null;
        resolve();
        if (this.isLoopActive) {
          this.startListening();
        } else {
          this.setState("idle");
        }
      };

      window.speechSynthesis.speak(utterance);
    });
  }

  /**
   * Says one short line while a task runs ("Okay, I'll search for keyboard."). It does not change the loop state and
   * does not resume listening: the microphone stays off until the real reply is spoken. A later speak() waits for it.
   * With the Natural voice on, the line is spoken only if that voice is already loaded. With it off, the browser voice speaks it.
   */
  public acknowledge(text: string): void {
    if (!this.isLoopActive || typeof window === "undefined") return;
    const clean = this.sanitizeTextForSpeech(text);
    if (!clean) return;
    this.cancelSpeaking();
    mark("voice:ack-requested");
    if (naturalVoiceOn()) {
      // One voice per turn: if the Natural voice is on but not loaded yet, stay silent. The browser voice would sound different.
      if (getNaturalVoiceState().status !== "ready") return;
      const token = ++this.naturalToken;
      this.naturalActive = true;
      this.lastEngine = "natural";
      const done = speakNatural(clean, 1.05, () => mark("voice:ack-audio-start"))
        .catch(() => undefined)
        .finally(() => {
          if (token === this.naturalToken) this.naturalActive = false;
          if (this.ackDone === done) this.ackDone = null;
        });
      this.ackDone = done;
      return;
    }
    if (!("speechSynthesis" in window)) return;
    this.lastEngine = "browser";
    const u = new SpeechSynthesisUtterance(clean);
    if (this.preferredVoice) u.voice = this.preferredVoice;
    u.rate = 1.05;
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (finish = resolve)).then(() => {
      if (this.ackDone === done) this.ackDone = null;
    });
    u.onstart = () => mark("voice:ack-audio-start");
    u.onend = u.onerror = () => {
      if (this.currentUtterance === u) this.currentUtterance = null;
      finish();
    };
    this.currentUtterance = u;
    this.ackDone = done;
    window.speechSynthesis.speak(u);
  }

  /**
   * Asks a question aloud, then listens. Resolves with the next transcript, or null on stop or after `timeoutMs`.
   * Use it for a yes or no. The caller decides what counts as yes (see spokenAnswer.ts) and never treats null as yes.
   */
  public askSpoken(question: string, timeoutMs = 20000): Promise<string | null> {
    if (!this.isLoopActive) return Promise.resolve(null);
    this.resolveAnswer(null);
    return new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => this.resolveAnswer(null), timeoutMs);
      this.answerWaiter = (t) => {
        clearTimeout(timer);
        resolve(t);
      };
      // speak() starts listening again when it ends, which is where the answer comes in.
      void this.speak(question);
    });
  }

  /** Stops listening and shows "thinking" while a task waits (for example for a tap). The loop speaks again when the task ends. */
  public holdForTask(): void {
    if (!this.isLoopActive) return;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
    }
    this.clearSilenceTimer();
    this.setState("thinking");
  }

  /** Drops the open question, for example when the user tapped the card instead. The next transcript is a new request again. */
  public cancelQuestion(): void {
    this.resolveAnswer(null);
  }

  private resolveAnswer(text: string | null): void {
    const w = this.answerWaiter;
    this.answerWaiter = null;
    if (w) w(text);
  }

  public cancelSpeaking(): void {
    if (this.naturalActive) {
      this.naturalActive = false;
      this.naturalToken++;
      stopNaturalSpeech();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      if (this.currentUtterance) {
        window.speechSynthesis.cancel();
      }
    }
    this.currentUtterance = null;
  }

  /**
   * Strip markdown, code fences, JSON, and links for natural human-sounding speech
   */
  private sanitizeTextForSpeech(text: string): string {
    return text
      .replace(/```[\s\S]*?```/g, "Code block omitted.") // strip code blocks
      .replace(/`([^`]+)`/g, "$1") // inline code
      .replace(/https?:\/\/\S+/g, "") // URLs
      .replace(/\*\*([^*]+)\*\*/g, "$1") // bold
      .replace(/\*([^*]+)\*/g, "$1") // italic
      .replace(/^#+\s+/gm, "") // headers
      .replace(/^[\s*•-]+\s+/gm, "") // bullet points
      .replace(/\n+/g, " ") // newlines
      .trim();
  }

  // ---------------------------------------------------------------------------
  // Web Audio Level Analysis (for Barge-in & Animated HUD)
  // ---------------------------------------------------------------------------

  private async setupMicrophoneAnalysis(): Promise<void> {
    this.micIssue = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.micIssue = await classifyMicError({ name: window.isSecureContext === false ? "SecurityError" : "NotSupportedError", message: "this browser gives no microphone access" });
        return;
      }
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!this.isLoopActive) {
        // Voice mode ended while the browser opened the microphone.
        for (const track of this.mediaStream.getTracks()) track.stop();
        this.mediaStream = null;
        return;
      }

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      this.audioContext = new AudioCtx();
      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);

      if (this.listenMode === "whisper") {
        // ScriptProcessor is deprecated but works in every browser this widget supports; voiceEngine.ts uses it too.
        await this.setupDetector();
        if (!this.audioContext) return; // stopped while the detector loaded
        const rate = this.audioContext.sampleRate;
        const keep = (ms: number) => {
          const chunks = Math.ceil(((ms / 1000) * rate) / (this.recorder?.chunkSize ?? 1024));
          if (this.pcm.length > chunks) this.pcm.splice(0, this.pcm.length - chunks);
        };
        const recorder = await captureMic(this.audioContext, source, (chunk, at) => {
          if (this.detector) {
            // Also while the agent speaks, so an interruption keeps its first words.
            if (this.state !== "listening" && this.state !== "speaking") return;
            this.pcm.push(chunk);
            if (!this.gate.speaking) keep(RING_MS);
            this.detector.push(resampleTo16kHz(chunk, rate), at);
            return;
          }
          if (this.state !== "listening" || this.transcribing) return;
          this.pcm.push(chunk);
          // Before speech starts, keep only the pre-roll.
          if (!this.speechStartAt) keep(PRE_ROLL_MS);
        });
        if (!this.audioContext) {
          recorder.stop(); // stopped while the recorder started
          return;
        }
        this.recorder = recorder;
      }

      const bufferLength = this.analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const checkAudioLevel = () => {
        if (!this.analyser || !this.isLoopActive) return;
        this.analyser.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const avg = sum / bufferLength;
        const normalized = Math.min(1.0, avg / 128.0);

        if (this.config.onAudioLevel) {
          this.config.onAudioLevel(normalized);
        }

        // Barge-In Interruption Check:
        // If agent is speaking and user begins speaking loudly (>0.18 energy), interrupt TTS
        if (!this.detector && this.state === "speaking" && normalized > 0.18) {
          this.cancelSpeaking();
          this.startListening();
        }

        if (!this.detector) this.whisperGate(normalized);

        this.animFrameId = requestAnimationFrame(checkAudioLevel);
      };

      this.animFrameId = requestAnimationFrame(checkAudioLevel);
    } catch (err: any) {
      this.micIssue = await classifyMicError(err);
      console.warn("[VoiceConversation] Could not initialize Web Audio analyzer:", err.message);
    }
  }

  /** Loads the speech detector. Without it the loop still works by mic level, and the user is told. */
  private async setupDetector(): Promise<void> {
    this.detector = null;
    this.detectorNote = null;
    const failed = (e: unknown) => {
      console.warn("[VoiceConversation] Speech detector:", e);
      this.detector = null;
      this.detectorNote = "The speech detector did not load. I listen by loudness, so noise can disturb me.";
    };
    try {
      const model = await loadSpeechDetector();
      this.gate.reset();
      this.detector = new SpeechDetector(
        model,
        (p, at) => {
          if (!this.isLoopActive) return;
          if (this.state === "speaking") {
            if (!this.gate.interrupts(p, at)) return;
            this.cancelSpeaking();
            this.startListening(true);
          } else if (this.state === "listening") this.gate.frame(p, at);
        },
        failed,
      );
    } catch (e) {
      failed(e);
    }
  }

  private cleanupAudioAnalysis(): void {
    this.detector = null;
    this.gate.reset();
    this.recorder?.stop();
    this.recorder = null;
    this.pcm = [];
    this.transcribing = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch {}
      this.audioContext = null;
    }
    this.analyser = null;
  }
}

export const voiceConversationManager = new VoiceConversationManager();
