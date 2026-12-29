import type { Body } from '../pose/body';
import type { RepWindow } from './types';

export interface RepTrackerConfig {
  /** Rep begins when the signal drops below this. */
  start: number;
  /** Rep's concentric is done when the signal rises above this. */
  end: number;
  /** Must hold above `end` this long before a rep can start (ignores unracking). */
  armMs: number;
  /** How long to keep watching the top after a rep (to judge lockout). */
  settleMs: number;
  minRepMs: number;
  maxRepMs: number;
}

export const DEFAULT_TRACKER: Omit<RepTrackerConfig, 'start' | 'end'> = {
  armMs: 250,
  settleMs: 450,
  minRepMs: 400,
  maxRepMs: 10_000,
};

type State = 'unarmed' | 'top' | 'moving' | 'settle';

/**
 * Hysteresis state machine that cuts a stream of frames into reps.
 *
 *   unarmed --(above end for armMs)--> top --(below start)--> moving
 *   moving --(above end)--> settle --(settleMs or next rep starts)--> emit rep
 *
 * The "armed" requirement means things like unracking a bench (arms bent ->
 * locked out) don't count as reps; you need to be at the top first.
 */
export class RepTracker {
  private state: State = 'unarmed';
  private armedSince: number | null = null;
  private history: Body[] = [];
  private before: Body[] = [];
  private frames: Body[] = [];
  private after: Body[] = [];
  private settleStart = 0;
  private count = 0;

  constructor(
    private signal: (b: Body) => number,
    private cfg: RepTrackerConfig,
  ) {}

  get phase(): State {
    return this.state;
  }

  get reps(): number {
    return this.count;
  }

  /** Feed one frame. Returns a finished rep when one completes. */
  push(b: Body): RepWindow | null {
    const s = this.signal(b);
    if (!Number.isFinite(s)) return null;
    const { start, end } = this.cfg;

    switch (this.state) {
      case 'unarmed':
        if (s > end) {
          this.armedSince ??= b.t;
          if (b.t - this.armedSince >= this.cfg.armMs) this.state = 'top';
        } else {
          this.armedSince = null;
        }
        this.remember(b);
        return null;

      case 'top':
        if (s < start) this.begin(b);
        else this.remember(b);
        return null;

      case 'moving':
        this.frames.push(b);
        if (b.t - this.frames[0].t > this.cfg.maxRepMs) {
          this.abort(); // walked off, racked the bar, etc.
        } else if (s > end) {
          if (b.t - this.frames[0].t < this.cfg.minRepMs) {
            this.state = 'top'; // too quick to be a real rep: jitter
            this.frames = [];
          } else {
            this.state = 'settle';
            this.settleStart = b.t;
            this.after = [b];
          }
        }
        return null;

      case 'settle': {
        if (s < start) {
          // Next rep already started: finish this one and start the next.
          const rep = this.finish();
          this.history = rep.after.slice();
          this.begin(b);
          return rep;
        }
        this.after.push(b);
        if (b.t - this.settleStart >= this.cfg.settleMs) {
          const rep = this.finish();
          this.history = rep.after.slice();
          this.state = 'top';
          return rep;
        }
        return null;
      }
    }
  }

  /** The rep that just locked out, before its settle window has finished. */
  preview(): RepWindow | null {
    return this.state === 'settle' ? this.window(this.count + 1) : null;
  }

  /** Call when the set ends: emits a rep that was in its settle window. */
  flush(): RepWindow | null {
    if (this.state === 'settle') {
      const rep = this.finish();
      this.state = 'top';
      return rep;
    }
    if (this.state === 'moving') this.abort();
    return null;
  }

  reset() {
    this.state = 'unarmed';
    this.armedSince = null;
    this.history = [];
    this.frames = [];
    this.after = [];
    this.count = 0;
  }

  private remember(b: Body) {
    this.history.push(b);
    while (this.history.length && b.t - this.history[0].t > 1000) this.history.shift();
  }

  private begin(b: Body) {
    this.state = 'moving';
    this.before = this.history.slice();
    this.history = [];
    this.frames = [b];
  }

  private abort() {
    this.state = 'unarmed';
    this.armedSince = null;
    this.frames = [];
    this.history = [];
  }

  private window(index: number): RepWindow {
    let bottom = 0;
    this.frames.forEach((f, i) => {
      if (this.signal(f) < this.signal(this.frames[bottom])) bottom = i;
    });
    return { index, before: this.before, frames: this.frames, after: this.after, bottom };
  }

  private finish(): RepWindow {
    const rep = this.window(++this.count);
    this.frames = [];
    this.after = [];
    return rep;
  }
}
