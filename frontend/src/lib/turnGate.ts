/**
 * Turns speech probabilities (speechDetector.ts) into turns. It transcribes while the user speaks (words on the screen) and again
 * at the first short silence, so the text is ready when the wait ends. The text decides the length of the wait (turnEnd.ts).
 */
import { WAIT_FINISHED_MS, waitFor } from "./turnEnd.ts";

export interface TurnGateHooks {
  /** Transcribes the audio of the current turn, from its start to now. */
  transcribe: () => Promise<string>;
  /** Words heard so far. */
  onWords: (text: string) => void;
  /** The turn ended. `endedAt` is the time of the last speech. */
  onTurn: (text: string, endedAt: number) => void;
  /** Only a short sound or no words: nothing is sent. */
  onDrop: () => void;
  onError: (e: unknown) => void;
}

const START_AT = 0.5; // probability that starts speech
const KEEP_AT = 0.35; // lower once speech runs, so soft endings stay in
const START_FRAMES = 3; // 96 ms
const MIN_VOICED = 5; // 160 ms: a short "yes" passes
const QUIET_MS = 160; // silence before the final text is prepared
const PARTIAL_EVERY_MS = 600;
const MAX_TURN_MS = 27000; // Whisper takes 30 s
const BARGE_AT = 0.6;
const BARGE_FRAMES = 5; // 160 ms of speech stops the agent

export class TurnGate {
  private run = 0;
  private bargeRun = 0;
  private voiced = 0;
  private startAt = 0;
  private lastAt = 0;
  private partialAt = 0;
  private busy = false;
  /** Text prepared in the silence after `after`. Speech after that makes it old. */
  private ready: { text: string; after: number } | null = null;
  private epoch = 0;

  private readonly hooks: TurnGateHooks;

  constructor(hooks: TurnGateHooks) {
    this.hooks = hooks;
  }

  /** True from the first speech of a turn to its end. */
  get speaking(): boolean {
    return this.startAt > 0;
  }

  reset(): void {
    this.run = this.bargeRun = this.voiced = 0;
    this.startAt = this.lastAt = this.partialAt = 0;
    this.ready = null;
    this.epoch++;
  }

  /** While the agent speaks. Returns true when the user clearly speaks too. The turn then runs from that speech. */
  interrupts(p: number, at: number): boolean {
    this.bargeRun = p > BARGE_AT ? this.bargeRun + 1 : 0;
    if (this.bargeRun < BARGE_FRAMES) return false;
    this.reset();
    this.begin(at, BARGE_FRAMES);
    return true;
  }

  private begin(at: number, frames: number): void {
    this.startAt = at - frames * 32;
    this.lastAt = at;
    this.partialAt = at;
    this.voiced = frames;
  }

  /** One 32 ms frame while the loop listens. */
  frame(p: number, at: number): void {
    if (!this.startAt) {
      this.run = p > START_AT ? this.run + 1 : 0;
      if (this.run >= START_FRAMES) this.begin(at, this.run);
      return;
    }
    if (p > KEEP_AT) {
      this.voiced++;
      this.lastAt = at;
      this.ready = null;
    }
    const quiet = at - this.lastAt;
    if (at - this.startAt >= MAX_TURN_MS) return this.prepare(at, true, true);
    if (quiet < QUIET_MS) {
      if (at - this.partialAt > PARTIAL_EVERY_MS) this.prepare(at, false);
      return;
    }
    if (this.voiced < MIN_VOICED) {
      if (quiet > WAIT_FINISHED_MS) this.drop();
      return;
    }
    if (!this.ready) return this.prepare(at, true);
    if (quiet >= (this.ready.text ? waitFor(this.ready.text) : WAIT_FINISHED_MS)) this.end();
  }

  private prepare(at: number, final: boolean, tooLong = false): void {
    if (this.busy) return;
    this.busy = true;
    this.partialAt = at;
    const { epoch, lastAt: after } = this;
    this.hooks
      .transcribe()
      .then((text) => {
        if (epoch !== this.epoch) return;
        if (text) this.hooks.onWords(text);
        if (tooLong || (final && after === this.lastAt)) this.ready = { text, after };
        if (tooLong) this.end();
      })
      .catch((e) => {
        if (epoch === this.epoch) this.hooks.onError(e);
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private end(): void {
    const { text, after } = this.ready!;
    this.reset();
    if (text) this.hooks.onTurn(text, after);
    else this.hooks.onDrop();
  }

  private drop(): void {
    this.reset();
    this.hooks.onDrop();
  }
}
