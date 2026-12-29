import { OneEuro } from './oneEuro';
import type { Pt } from './geometry';

/** MediaPipe Pose landmark indices (33-point BlazePose topology). */
export const LM = {
  nose: 0,
  leftEar: 7, rightEar: 8,
  leftMouth: 9, rightMouth: 10,
  leftShoulder: 11, rightShoulder: 12,
  leftElbow: 13, rightElbow: 14,
  leftWrist: 15, rightWrist: 16,
  leftHip: 23, rightHip: 24,
  leftKnee: 25, rightKnee: 26,
  leftAnkle: 27, rightAnkle: 28,
  leftHeel: 29, rightHeel: 30,
  leftToe: 31, rightToe: 32,
} as const;

export type Side = 'left' | 'right';

export const JOINTS = ['ear', 'mouth', 'shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe'] as const;
export type Joint = (typeof JOINTS)[number];

const INDEX: Record<Side, Record<Joint, number>> = {
  left: {
    ear: LM.leftEar, mouth: LM.leftMouth, shoulder: LM.leftShoulder, elbow: LM.leftElbow, wrist: LM.leftWrist,
    hip: LM.leftHip, knee: LM.leftKnee, ankle: LM.leftAnkle, heel: LM.leftHeel, toe: LM.leftToe,
  },
  right: {
    ear: LM.rightEar, mouth: LM.rightMouth, shoulder: LM.rightShoulder, elbow: LM.rightElbow, wrist: LM.rightWrist,
    hip: LM.rightHip, knee: LM.rightKnee, ankle: LM.rightAnkle, heel: LM.rightHeel, toe: LM.rightToe,
  },
};

/**
 * One side of the lifter (the side facing the camera), in pixel coordinates.
 * Everything downstream works on this: a side view is the only angle where a
 * single phone camera can judge depth, hip hinge and bar path.
 */
export type Body = Record<Joint, Pt> & {
  /** Timestamp in ms (video time for uploaded clips, wall time for live). */
  t: number;
  side: Side;
  /** Direction the toes point on screen: +1 = right, -1 = left. */
  footDir: 1 | -1;
  /** Direction from hips to head on screen: +1 = right, -1 = left (used for bench). */
  headDir: 1 | -1;
};

export interface RawLandmark {
  x: number;
  y: number;
  visibility?: number;
}

/**
 * Turns raw per-frame landmarks into a smoothed, single-side Body.
 * - Smooths every joint with a One Euro filter (kills jitter, keeps speed).
 * - Picks the side the camera sees best, with hysteresis so it doesn't flicker.
 * - Tracks which way the lifter faces with an exponential moving average.
 */
export class BodyTracker {
  private filters = new Map<number, [OneEuro, OneEuro]>();
  private side: Side | null = null;
  private footEma = 0;
  private headEma = 0;

  reset() {
    this.filters.clear();
    this.side = null;
    this.footEma = 0;
    this.headEma = 0;
  }

  update(lms: RawLandmark[], tMs: number, width: number, height: number): Body {
    const pt = (i: number): Pt => {
      const lm = lms[i];
      let f = this.filters.get(i);
      if (!f) {
        f = [new OneEuro(), new OneEuro()];
        this.filters.set(i, f);
      }
      return { x: f[0].filter(lm.x, tMs) * width, y: f[1].filter(lm.y, tMs) * height, v: lm.visibility ?? 1 };
    };

    const sides: Record<Side, Record<Joint, Pt>> = { left: {} as Record<Joint, Pt>, right: {} as Record<Joint, Pt> };
    for (const s of ['left', 'right'] as const) {
      for (const j of JOINTS) sides[s][j] = pt(INDEX[s][j]);
    }

    const score = (s: Side) => JOINTS.reduce((acc, j) => acc + sides[s][j].v, 0);
    const l = score('left'), r = score('right');
    // Only switch sides when the other side is clearly more visible.
    if (this.side === null) this.side = l >= r ? 'left' : 'right';
    else if (this.side === 'left' && r > l + 1) this.side = 'right';
    else if (this.side === 'right' && l > r + 1) this.side = 'left';

    const b = sides[this.side];
    this.footEma = this.footEma * 0.9 + (b.toe.x - b.heel.x) * 0.1;
    this.headEma = this.headEma * 0.9 + (b.shoulder.x - b.hip.x) * 0.1;

    return {
      ...b,
      t: tMs,
      side: this.side,
      footDir: this.footEma >= 0 ? 1 : -1,
      headDir: this.headEma >= 0 ? 1 : -1,
    };
  }
}

/** Lowest visibility among the given joints (MediaPipe's "is it in frame" score). */
export const minVisibility = (b: Body, joints: readonly Joint[]) => Math.min(...joints.map((j) => b[j].v));
