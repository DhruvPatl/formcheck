import type { Body } from '../pose/body';
import { angle, dist, elevation, maxBy, minBy } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const elbow = (b: Body) => angle(b.shoulder, b.elbow, b.wrist);
const torso = (b: Body) => Math.max(dist(b.shoulder, b.hip), 1);
/** Upper arm vs. horizontal: >0 = shoulder still above the elbow (above parallel). */
const upperArm = (b: Body) => elevation(b.shoulder, b.elbow);
/** Hips relative to the hands, in torso lengths (for spotting swinging). */
const hipSwing = (b: Body) => (b.hip.x - b.wrist.x) / torso(b);

export const dip: Analyzer = {
  id: 'dip',
  name: 'Dip',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  barJoint: 'shoulder',
  setup: [
    'Put the phone side-on to the dip bars, about 2 m away, at chest height.',
    'Your hands, shoulders and hips need to be in frame at the top and bottom.',
    'Start each set locked out at the top, arms straight.',
  ],
  thresholds: { start: 140, end: 150 },
  signal: elbow,

  live(b) {
    const a = upperArm(b);
    return [
      { label: 'Elbow', value: `${elbow(b).toFixed(0)}°` },
      { label: 'Depth', value: a <= 0 ? `${(-a).toFixed(0)}° below parallel` : `${a.toFixed(0)}° above parallel` },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, after } = rep;
    const bot = frames[bottom];
    const checks: Check[] = [];

    // Depth: upper arm reaching parallel to the floor (shoulder level with elbow).
    const depth = minBy(frames, upperArm).value;
    const full = depth <= 20;
    checks.push({
      id: 'depth',
      title: 'Depth',
      ok: depth <= 5,
      severity: depth > 20 ? 'major' : 'minor',
      good: 'Upper arms reached parallel',
      bad: depth > 20 ? 'Half rep: stopped well above parallel' : 'Just above parallel',
      cue: 'Go deeper',
      tip: 'Lower until your upper arms are parallel to the floor (shoulder level with your elbow). If that hurts your shoulders, stop just above it, but keep the depth consistent so your reps are comparable over time.',
      value: depth <= 0 ? `${(-depth).toFixed(0)}° below parallel` : `${depth.toFixed(0)}° above parallel`,
    });

    // Lockout at the top.
    const top = after.length ? after : frames.slice(-3);
    const lock = maxBy(top, elbow).value;
    checks.push({
      id: 'lockout',
      title: 'Lockout',
      ok: lock >= 160,
      severity: 'minor',
      good: 'Full lockout at the top',
      bad: 'Didn’t fully straighten your arms',
      cue: 'Lock out',
      tip: 'Press all the way up until your elbows are straight and your shoulders are pushed down away from your ears.',
      value: `elbow ${lock.toFixed(0)}° at the top`,
    });

    // Swinging / kipping the legs to get up.
    const swing = maxBy(frames, hipSwing).value - minBy(frames, hipSwing).value;
    checks.push({
      id: 'swing',
      title: 'Body control',
      ok: swing <= 0.3,
      severity: 'minor',
      good: 'Stayed still, no swinging',
      bad: 'Swinging your body',
      cue: 'Stay tight',
      tip: 'Your hips swung back and forth during the rep, which uses momentum instead of your chest and triceps. Squeeze your legs together, brace your abs and move only at the shoulders and elbows.',
      value: `hips moved ${(swing * 100).toFixed(0)}% of torso length`,
    });

    // Control on the way down.
    const ecc = (bot.t - frames[0].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Lowering',
      ok: ecc >= 0.6,
      severity: 'minor',
      good: 'Controlled lowering',
      bad: 'Dropping into the bottom',
      cue: 'Control it',
      tip: 'Lower yourself over about a second. Dropping fast into the bottom of a dip puts a lot of stress on the front of the shoulder.',
      value: `${ecc.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks);
  },
};
