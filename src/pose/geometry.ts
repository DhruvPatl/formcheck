/** A 2D point in pixel space (y grows downward) with a visibility score 0..1. */
export interface Pt {
  x: number;
  y: number;
  v: number;
}

const DEG = 180 / Math.PI;

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export const lerp = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  v: Math.min(a.v, b.v),
});

/** Interior angle at `b` formed by a-b-c, in degrees (0..180). */
export function angle(a: Pt, b: Pt, c: Pt): number {
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (d === 0) return NaN;
  return Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * DEG;
}

/**
 * Lean of the segment lower->upper away from vertical, in degrees.
 * 0 = perfectly upright. Positive = leaning toward `facing` (+1 = screen right).
 */
export function leanFromVertical(lower: Pt, upper: Pt, facing: 1 | -1): number {
  const dx = (upper.x - lower.x) * facing;
  const dy = lower.y - upper.y; // up is positive
  return Math.atan2(dx, dy) * DEG;
}

/**
 * Elevation of point `a` above point `b` as an angle from horizontal, in degrees.
 * Positive = a is higher on screen than b. Used e.g. for thigh vs. parallel.
 */
export function elevation(a: Pt, b: Pt): number {
  return Math.atan2(b.y - a.y, Math.abs(b.x - a.x)) * DEG;
}

/** Perpendicular distance from p to the infinite line through a and b. */
export function distToLine(p: Pt, a: Pt, b: Pt): number {
  const len = dist(a, b);
  if (len === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
}

export function median(xs: number[]): number {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (s.length === 0) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const minBy = <T>(xs: T[], f: (x: T) => number): { item: T; index: number; value: number } => {
  let index = 0, value = Infinity;
  xs.forEach((x, i) => {
    const v = f(x);
    if (v < value) { value = v; index = i; }
  });
  return { item: xs[index], index, value };
};

export const maxBy = <T>(xs: T[], f: (x: T) => number) => {
  const r = minBy(xs, (x) => -f(x));
  return { ...r, value: -r.value };
};
