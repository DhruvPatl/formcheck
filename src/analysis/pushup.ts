import type { Body } from '../pose/body';
import type { Pt } from '../pose/geometry';
import { angle, dist, maxBy, median, minBy } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const elbow = (b: Body) => angle(b.shoulder, b.elbow, b.wrist);
const torso = (b: Body) => Math.max(dist(b.shoulder, b.hip), 1);
/** Height of the shoulder joint above the hands (on the floor), in pixels. */
const shoulderHeight = (b: Body) => b.wrist.y - b.shoulder.y;

/**
 * How far `p` sits below the straight line through a and b, as a fraction of
 * that line's length. Positive = below the line (toward the floor).
 */
function below(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 1) return 0;
  const lineY = a.y + ((b.y - a.y) * (p.x - a.x)) / dx;
  return (p.y - lineY) / Math.max(dist(a, b), 1);
}

/** Hip sag (+) or pike (−) relative to the shoulder-ankle line. */
const hipOffset = (b: Body) => below(b.hip, b.ankle, b.shoulder);

export const pushup: Analyzer = {
  id: 'pushup',
  name: 'Push-up',
  joints: ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'],
  barJoint: 'shoulder',
  setup: [
    'Put the phone on the floor side-on to you, about 1.5–2 m away.',
    'Your whole body, head to feet, needs to be in frame.',
    'Start each set at the top of the push-up, arms straight.',
  ],
  thresholds: { start: 140, end: 150 },
  signal: elbow,

  live(b) {
    const h = hipOffset(b);
    return [
      { label: 'Elbow', value: `${elbow(b).toFixed(0)}°` },
      { label: 'Hips', value: Math.abs(h) < 0.03 ? 'in line' : h > 0 ? 'sagging' : 'piked' },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, before, after } = rep;
    const bot = frames[bottom];
    const checks: Check[] = [];

    // Depth: how far the shoulders dropped toward the hands, relative to this
    // lifter's own top position. Works even if elbows flare toward the camera.
    const tops = [...before, ...after];
    const topH = Math.max(median(tops.map(shoulderHeight)), maxBy(frames, shoulderHeight).value);
    const lowH = minBy(frames, shoulderHeight).value;
    const left = topH > 0 ? lowH / topH : 1; // fraction of the height still left at the bottom
    const full = left <= 0.6;
    checks.push({
      id: 'depth',
      title: 'Depth',
      ok: left <= 0.45,
      severity: left > 0.6 ? 'major' : 'minor',
      good: 'Chest went all the way down',
      bad: left > 0.6 ? 'Half rep: stopped well short of the floor' : 'Stopped a little short of the floor',
      cue: 'Chest down',
      tip: 'Lower until your chest is a fist’s height from the floor (or lightly touches it). If you can’t get full depth for your target reps, do fewer full reps or elevate your hands on a bench rather than cutting the range.',
      value: `shoulders came down ${((1 - left) * 100).toFixed(0)}% of the way`,
    });

    // Body line: hips sagging or piking during the rep.
    const sag = maxBy(frames, hipOffset).value;
    const pike = -minBy(frames, hipOffset).value;
    checks.push({
      id: 'hips',
      title: 'Body line',
      ok: sag <= 0.05 && pike <= 0.08,
      severity: sag > 0.09 ? 'major' : 'minor',
      good: 'Straight line from head to heels',
      bad: sag > 0.05 ? 'Hips sagging toward the floor' : 'Hips piked up in the air',
      cue: sag > 0.05 ? 'Squeeze glutes' : 'Hips down',
      tip: sag > 0.05
        ? 'Your hips dropped below the line from shoulders to ankles, which puts strain on your lower back. Squeeze your glutes and brace your abs like a plank for the whole set.'
        : 'Your hips rose above the line from shoulders to ankles, which shortens the range and takes work off your chest. Brace like a plank and lower your hips so your body moves as one piece.',
      value: sag > pike ? `hips ${(sag * 100).toFixed(0)}% below the line` : `hips ${(pike * 100).toFixed(0)}% above the line`,
    });

    // Head: dropping the head toward the floor (only if the ear is tracked).
    const earFrames = frames.filter((f) => f.ear.v >= 0.5);
    if (earFrames.length > frames.length / 2) {
      const drop = maxBy(earFrames, (f) => below(f.ear, f.hip, f.shoulder)).value; // in torso lengths
      checks.push({
        id: 'head',
        title: 'Head position',
        ok: drop <= 0.25,
        severity: 'minor',
        good: 'Neck stayed neutral',
        bad: 'Head dropping toward the floor',
        cue: 'Head neutral',
        tip: 'Keep your head in line with your body and look at the floor slightly ahead of your hands. Reaching for the floor with your face makes reps look deeper than they are.',
        value: `head ${(drop * 100).toFixed(0)}% of torso length below the line`,
      });
    }

    // Hand placement at the top: wrists roughly under the shoulders.
    const top = after.length ? after : frames.slice(-3);
    const handOffset = median(top.map((f) => ((f.wrist.x - f.shoulder.x) * f.headDir) / torso(f)));
    checks.push({
      id: 'hands',
      title: 'Hand position',
      ok: Math.abs(handOffset) <= 0.3,
      severity: 'minor',
      good: 'Hands under your shoulders',
      bad: handOffset > 0.3 ? 'Hands too far forward' : 'Hands too far back',
      cue: 'Hands under shoulders',
      tip: 'Place your hands just outside shoulder width, directly under your shoulders at the top. Too far forward stresses the shoulders; too far back turns it into a different movement.',
      value: `${(Math.abs(handOffset) * 100).toFixed(0)}% of torso length ${handOffset >= 0 ? 'ahead of' : 'behind'} the shoulders`,
    });

    // Lockout.
    const lockElbow = maxBy(top, elbow).value;
    checks.push({
      id: 'lockout',
      title: 'Lockout',
      ok: lockElbow >= 160,
      severity: 'minor',
      good: 'Full lockout at the top',
      bad: 'Didn’t fully straighten your arms',
      cue: 'Push all the way',
      tip: 'Finish each rep with your arms straight and push the floor away at the top, spreading your shoulder blades.',
      value: `elbow ${lockElbow.toFixed(0)}° at the top`,
    });

    // Control on the way down.
    const ecc = (bot.t - frames[0].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Lowering',
      ok: ecc >= 0.4,
      severity: 'minor',
      good: 'Controlled lowering',
      bad: 'Dropping down too fast',
      cue: 'Control it',
      tip: 'Lower yourself under control, about a second down. Dropping fast turns it into a bounce and makes it easy to lose your body line.',
      value: `${ecc.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks);
  },
};
