import type { Body, Joint } from '../pose/body';

export type ExerciseId = 'squat' | 'bench' | 'rdl' | 'pushup' | 'pullup' | 'dip';
export type Severity = 'major' | 'minor' | 'info';

/** One form check evaluated on one rep. */
export interface Check {
  id: string;
  ok: boolean;
  severity: Severity;
  /** Short title, e.g. "Depth". */
  title: string;
  /** What we say when it's good, e.g. "Hit parallel". */
  good: string;
  /** What we say when it's off, e.g. "Above parallel". */
  bad: string;
  /** 1-3 word spoken cue, e.g. "Sit deeper". */
  cue: string;
  /** Longer coaching tip shown in the summary. */
  tip: string;
  /** Measured value for the rep, human readable, e.g. "4° above parallel". */
  value?: string;
}

/** The frames that make up one rep, as cut out by the RepTracker. */
export interface RepWindow {
  index: number;
  /** ~1s of frames at the top before the rep started (baseline). */
  before: Body[];
  /** The rep itself: eccentric + concentric. */
  frames: Body[];
  /** Frames at the top after the rep (used for lockout). */
  after: Body[];
  /** Index into `frames` of the bottom of the rep. */
  bottom: number;
}

export interface RepReport {
  index: number;
  /** False = half rep (didn't reach the required range of motion). */
  full: boolean;
  score: number;
  checks: Check[];
  /** Seconds. */
  eccentric: number;
  concentric: number;
  /** The single most important spoken cue for this rep, if any. */
  cue?: string;
}

export interface LiveMetric {
  label: string;
  value: string;
}

export interface Analyzer {
  id: ExerciseId;
  name: string;
  /** Joints that must be visible for this lift. */
  joints: readonly Joint[];
  /** Camera placement instructions. */
  setup: string[];
  /** Primary range-of-motion signal (an angle). Rep starts below `start`, ends above `end`. */
  signal(b: Body): number;
  thresholds: { start: number; end: number };
  /** The point whose path we draw (bar proxy). */
  barJoint: Joint;
  live(b: Body): LiveMetric[];
  evaluate(rep: RepWindow): RepReport;
}

/**
 * Most lifts start with the lowering (eccentric) half. Pull-ups start with the
 * pull (concentric): the tracker's "first half" is the way up, not down.
 */
export interface ReportOptions {
  concentricFirst?: boolean;
}

const PENALTY: Record<Severity, number> = { major: 25, minor: 10, info: 0 };
const RANK: Record<Severity, number> = { major: 2, minor: 1, info: 0 };

export function buildReport(rep: RepWindow, full: boolean, checks: Check[], opts: ReportOptions = {}): RepReport {
  const start = rep.frames[0].t;
  const bottom = rep.frames[rep.bottom].t;
  const end = rep.frames[rep.frames.length - 1].t;
  const failing = checks.filter((c) => !c.ok).sort((a, b) => RANK[b.severity] - RANK[a.severity]);
  const score = Math.max(0, 100 - failing.reduce((s, c) => s + PENALTY[c.severity], 0));
  return {
    index: rep.index,
    full,
    score,
    checks,
    eccentric: (opts.concentricFirst ? end - bottom : bottom - start) / 1000,
    concentric: (opts.concentricFirst ? bottom - start : end - bottom) / 1000,
    cue: failing.find((c) => c.severity !== 'info')?.cue,
  };
}
