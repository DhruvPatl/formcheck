/**
 * Synthetic lifters: forward kinematics for a side-on view, so the analyzers
 * can be tested with known-good and known-bad reps without real video.
 */
import type { Body, Joint, RawLandmark } from '../src/pose/body';
import { LM } from '../src/pose/body';
import type { Pt } from '../src/pose/geometry';

type Phase = 'down' | 'up' | 'hold';
/** p = depth of the rep (0 = top, 1 = bottom); u = progress through the phase. */
export type PoseFn = (p: number, phase: Phase, u: number) => Record<Joint, [number, number]>;

const D = Math.PI / 180;
const ease = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const at = (o: [number, number], len: number, dx: number, dy: number): [number, number] => [o[0] + len * dx, o[1] + len * dy];

export interface SetOpts {
  reps?: number;
  down?: number;
  up?: number;
  pause?: number;
  hold?: number;
  lead?: number;
  fps?: number;
}

export function makeSet(pose: PoseFn, opts: SetOpts = {}): Body[] {
  const { reps = 5, down = 1.2, up = 0.9, pause = 0.1, hold = 0.8, lead = 1.2, fps = 30 } = opts;
  const frames: Body[] = [];
  let t = 0;
  const emit = (p: number, phase: Phase, u: number) => {
    const j = pose(p, phase, u);
    const pt = (k: Joint): Pt => ({ x: j[k][0], y: j[k][1], v: 0.95 });
    const b = Object.fromEntries((Object.keys(j) as Joint[]).map((k) => [k, pt(k)])) as Record<Joint, Pt>;
    frames.push({
      ...b, t, side: 'left',
      footDir: b.toe.x >= b.heel.x ? 1 : -1,
      headDir: b.shoulder.x >= b.hip.x ? 1 : -1,
    });
    t += 1000 / fps;
  };
  const span = (sec: number, f: (u: number) => void) => {
    const n = Math.round(sec * fps);
    for (let i = 0; i < n; i++) f(n === 1 ? 1 : i / (n - 1));
  };
  span(lead, (u) => emit(0, 'hold', u));
  for (let r = 0; r < reps; r++) {
    span(down, (u) => emit(ease(u), 'down', u));
    span(pause, (u) => emit(1, 'hold', u));
    span(up, (u) => emit(1 - ease(u), 'up', u));
    span(hold, (u) => emit(0, 'hold', u));
  }
  return frames;
}

// ---------- squat ----------
export interface SquatFaults {
  bottomThigh?: number; // degrees above horizontal at the bottom (negative = below parallel)
  hipsShootUp?: number; // extra forward lean early in the ascent
  heelLift?: number; // px
}
export const squatPose = (f: SquatFaults = {}): PoseFn => (p, phase, u) => {
  const thB = f.bottomThigh ?? -5;
  const th = (85 - p * (85 - thB)) * D;
  const phi = (3 + p * 32) * D;
  let lam = 5 + p * 35;
  if (phase === 'up' && f.hipsShootUp) lam += f.hipsShootUp * Math.sin(Math.PI * Math.min(1, u / 0.6));
  const ankle: [number, number] = [500, 900];
  const knee = at(ankle, 200, Math.sin(phi), -Math.cos(phi));
  const hip = at(knee, 220, -Math.cos(th), -Math.sin(th));
  const shoulder = at(hip, 280, Math.sin(lam * D), -Math.cos(lam * D));
  const heelUp = f.heelLift && p > 0.6 ? f.heelLift : 0;
  return {
    ankle, knee, hip, shoulder,
    ear: at(shoulder, 60, Math.sin(lam * D), -Math.cos(lam * D)),
    elbow: [shoulder[0] - 40, shoulder[1] + 60],
    wrist: [shoulder[0] - 20, shoulder[1] + 10],
    heel: [ankle[0] - 40, ankle[1] + 15 - heelUp],
    toe: [ankle[0] + 130, ankle[1] + 20],
  };
};

// ---------- RDL ----------
export interface RdlFaults {
  squatIt?: boolean;
  barDrift?: number; // extra px of bar away from legs at the bottom
}
export const rdlPose = (f: RdlFaults = {}): PoseFn => (p) => {
  const th = (82 - p * (f.squatIt ? 42 : 17)) * D;
  const phi = (5 + p * (f.squatIt ? 20 : 3)) * D;
  const lam = (3 + p * 72) * D;
  const ankle: [number, number] = [500, 900];
  const knee = at(ankle, 200, Math.sin(phi), -Math.cos(phi));
  const hip = at(knee, 220, -Math.cos(th), -Math.sin(th));
  const shoulder = at(hip, 280, Math.sin(lam), -Math.cos(lam));
  // Bar slides down the leg from mid-thigh (s=0.45) to mid-shin (s=1.4).
  const s = 0.45 + p * 0.95;
  const [a, b, k] = s < 1 ? [hip, knee, s] : [knee, ankle, s - 1];
  const onLeg: [number, number] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const wrist: [number, number] = [onLeg[0] + 45 + p * (f.barDrift ?? 0), onLeg[1]];
  return {
    ankle, knee, hip, shoulder, wrist,
    ear: at(shoulder, 60, Math.sin(lam), -Math.cos(lam)),
    elbow: [(shoulder[0] + wrist[0]) / 2 + 5, (shoulder[1] + wrist[1]) / 2],
    heel: [ankle[0] - 40, ankle[1] + 15],
    toe: [ankle[0] + 130, ankle[1] + 20],
  };
};

// ---------- bench ----------
export interface BenchFaults {
  bottomHeight?: number; // px above shoulder at the bottom (default 50 = touch chest)
  buttLift?: number; // px hips rise during the press
  bentStart?: boolean; // start from the rack with bent arms (unrack)
}
function elbowCandidates(s: [number, number], w: [number, number], a: number, b: number): [number, number][] {
  const dx = w[0] - s[0], dy = w[1] - s[1];
  const d = Math.min(Math.hypot(dx, dy), a + b - 0.01);
  const alpha = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
  const base = Math.atan2(dy, dx);
  return [
    [s[0] + a * Math.cos(base + alpha), s[1] + a * Math.sin(base + alpha)],
    [s[0] + a * Math.cos(base - alpha), s[1] + a * Math.sin(base - alpha)],
  ];
}
function elbowIK(s: [number, number], w: [number, number], a: number, b: number): [number, number] {
  const [c1, c2] = elbowCandidates(s, w, a, b);
  return c1[1] > c2[1] ? c1 : c2; // elbow hangs toward the floor
}
export const benchPose = (f: BenchFaults = {}): PoseFn => (p, phase) => {
  const shoulder: [number, number] = [700, 600];
  const lift = phase === 'up' && f.buttLift ? f.buttLift * Math.sin(Math.PI * (1 - p)) : 0;
  const hip: [number, number] = [400, 610 - lift];
  const bottomH = f.bottomHeight ?? 50;
  const wrist: [number, number] = [shoulder[0] - 90 * p, shoulder[1] - (333 - p * (333 - bottomH))];
  return {
    shoulder, hip, wrist,
    elbow: elbowIK(shoulder, wrist, 170, 165),
    ear: [shoulder[0] + 80, shoulder[1] - 20],
    knee: [hip[0] - 220, hip[1] - 60],
    ankle: [hip[0] - 300, hip[1] + 120],
    heel: [hip[0] - 320, hip[1] + 130],
    toe: [hip[0] - 260, hip[1] + 135],
  };
};

/** Converts a Body back into a 33-point MediaPipe-style landmark list (normalized). */
export function toLandmarks(b: Body, w: number, h: number): RawLandmark[] {
  const out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.1 }));
  const map: Record<Joint, [number, number]> = {
    ear: [LM.leftEar, LM.rightEar], shoulder: [LM.leftShoulder, LM.rightShoulder],
    elbow: [LM.leftElbow, LM.rightElbow], wrist: [LM.leftWrist, LM.rightWrist],
    hip: [LM.leftHip, LM.rightHip], knee: [LM.leftKnee, LM.rightKnee],
    ankle: [LM.leftAnkle, LM.rightAnkle], heel: [LM.leftHeel, LM.rightHeel], toe: [LM.leftToe, LM.rightToe],
  };
  for (const [j, [l, r]] of Object.entries(map) as [Joint, [number, number]][]) {
    out[l] = { x: b[j].x / w, y: b[j].y / h, visibility: 0.95 };
    out[r] = { x: b[j].x / w, y: b[j].y / h, visibility: 0.6 }; // far side: less visible
  }
  return out;
}

// ---------- push-up ----------
export interface PushupFaults {
  bottomHeight?: number; // px of shoulder height left at the bottom (default 100 = chest near floor)
  hipSag?: number; // px hips below the shoulder-ankle line (negative = piked)
  headDrop?: number; // px the head hangs below the body line
  handsForward?: number; // px hands are placed ahead of the shoulders
}
export const pushupPose = (f: PushupFaults = {}): PoseFn => (p) => {
  const wrist: [number, number] = [900 + (f.handsForward ?? 0), 820];
  const ankle: [number, number] = [160, 800];
  const bottomH = f.bottomHeight ?? 100;
  const shoulder: [number, number] = [900, 820 - (333 - p * (333 - bottomH))];
  const onLine: [number, number] = [ankle[0] + (shoulder[0] - ankle[0]) * 0.55, ankle[1] + (shoulder[1] - ankle[1]) * 0.55];
  const hip: [number, number] = [onLine[0], onLine[1] + (f.hipSag ?? 0)];
  const len = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1]);
  const ux = (shoulder[0] - hip[0]) / len, uy = (shoulder[1] - hip[1]) / len;
  const c = elbowCandidates(shoulder, wrist, 170, 165);
  return {
    wrist, ankle, shoulder, hip,
    elbow: c[0][0] < c[1][0] ? c[0] : c[1], // elbows point back toward the feet
    knee: [(ankle[0] + hip[0]) / 2, (ankle[1] + hip[1]) / 2],
    ear: [shoulder[0] + ux * 70, shoulder[1] + uy * 70 + (f.headDrop ?? 0)],
    heel: [ankle[0] - 20, ankle[1] - 25],
    toe: [ankle[0] + 10, ankle[1] + 25],
  };
};
