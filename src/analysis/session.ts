import { BodyTracker, minVisibility, type Body, type RawLandmark } from '../pose/body';
import { DEFAULT_TRACKER, RepTracker } from './repTracker';
import { summarize, type SetSummary } from './summary';
import type { Analyzer, RepReport } from './types';

export interface FrameResult {
  body: Body | null;
  /** Set when key joints aren't visible enough to judge form. */
  warning: string | null;
  rep: RepReport | null;
  /**
   * True on the one frame where a full rep locks out. `rep` follows up to
   * ~0.5s later, once lockout has been judged.
   */
  lockedOut: boolean;
  /** With `rep`: the lifter is still at the top, not already into the next rep. */
  resting: boolean;
}

/** Ties pose smoothing, rep detection and form evaluation together for one set. */
export class SetSession {
  readonly tracker = new BodyTracker();
  readonly reps: RepTracker;
  readonly reports: RepReport[] = [];
  /** Bar-proxy path of the current/last rep, for drawing. */
  path: { x: number; y: number }[] = [];

  constructor(readonly analyzer: Analyzer) {
    this.reps = new RepTracker((b) => analyzer.signal(b), { ...DEFAULT_TRACKER, ...analyzer.thresholds });
  }

  push(landmarks: RawLandmark[] | undefined, tMs: number, w: number, h: number): FrameResult {
    if (!landmarks) return { body: null, warning: 'No one in frame', rep: null, lockedOut: false, resting: false };
    const body = this.tracker.update(landmarks, tMs, w, h);
    const vis = minVisibility(body, this.analyzer.joints);
    if (vis < 0.5) {
      const hidden = this.analyzer.joints.filter((j) => body[j].v < 0.5);
      return { body, warning: `Can’t see your ${hidden.join(', ')}: adjust the camera`, rep: null, lockedOut: false, resting: false };
    }

    const prev = this.reps.phase;
    const window = this.reps.push(body);
    const now = this.reps.phase;
    if (now === 'moving' && prev !== 'moving') this.path = [];
    if (now === 'moving' || now === 'settle') {
      const p = body[this.analyzer.barJoint];
      this.path.push({ x: p.x, y: p.y });
    }
    if (!window) {
      const preview = now === 'settle' && prev !== 'settle' ? this.reps.preview() : null;
      return { body, warning: null, rep: null, lockedOut: !!preview && this.analyzer.evaluate(preview).full, resting: false };
    }
    const report = this.analyzer.evaluate(window);
    this.reports.push(report);
    // Slightly below the peak already means they've started moving again.
    const peak = Math.max(...window.after.map((f) => this.analyzer.signal(f)));
    const resting = now === 'top' && this.analyzer.signal(body) >= peak - 4;
    return { body, warning: null, rep: report, lockedOut: false, resting };
  }

  /** Ends the set and returns the summary (null if no reps were completed). */
  finish(): SetSummary | null {
    const window = this.reps.flush();
    if (window) this.reports.push(this.analyzer.evaluate(window));
    return this.reports.length ? summarize(this.analyzer.id, this.reports) : null;
  }
}
