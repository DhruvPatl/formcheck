import type { Body } from '../pose/body';
import { angle, dist, maxBy, median } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const elbow = (b: Body) => angle(b.shoulder, b.elbow, b.wrist);
const torso = (b: Body) => Math.max(dist(b.shoulder, b.hip), 1);
/** Height of the wrists (≈ bar) above the shoulder joint, in torso lengths. */
const barHeight = (b: Body) => (b.shoulder.y - b.wrist.y) / torso(b);
/** Horizontal offset of the bar from the shoulder toward the hips, in torso lengths. */
const barToward = (b: Body) => ((b.shoulder.x - b.wrist.x) * b.headDir) / torso(b);

export const bench: Analyzer = {
  id: 'bench',
  name: 'Bench',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  barJoint: 'wrist',
  setup: [
    'Put the phone side-on to the bench, about 1.5–2 m away, at bench height.',
    'Your head, hips and the bar at lockout all need to be in frame.',
    'Pose models are less reliable lying down: if tracking jumps around, raise the phone a little and make sure the bench isn’t hiding your hip.',
  ],
  thresholds: { start: 140, end: 150 },
  signal: elbow,

  live(b) {
    return [
      { label: 'Elbow', value: `${elbow(b).toFixed(0)}°` },
      { label: 'Bar', value: `${(barHeight(b) * 100).toFixed(0)}%` },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, before, after } = rep;
    const bot = frames[bottom];
    const checks: Check[] = [];

    // Range of motion: lowest bar height relative to this lifter's own lockout height.
    const topFrames = [...before, ...after];
    const lockHeight = Math.max(median(topFrames.map(barHeight)), maxBy(frames, barHeight).value);
    const lowest = Math.min(...frames.map(barHeight));
    const travelled = lockHeight > 0 ? (lockHeight - lowest) / lockHeight : 0;
    const full = travelled >= 0.5;
    checks.push({
      id: 'depth',
      title: 'Range of motion',
      ok: travelled >= 0.7,
      severity: travelled < 0.5 ? 'major' : 'minor',
      good: 'Bar came all the way to your chest',
      bad: travelled < 0.5 ? 'Half rep: bar stopped well short of your chest' : 'Bar stopped a bit short of your chest',
      cue: 'Touch chest',
      tip: 'Lower the bar until it lightly touches your chest (around the nipple line / lower sternum) on every rep. Partial reps make the weight look heavier than your real strength and skip the hardest, most useful part of the lift.',
      value: `bar travelled ${(travelled * 100).toFixed(0)}% of the way down`,
    });

    // Touch point: should land on lower chest, not up by the neck.
    const touch = barToward(bot);
    checks.push({
      id: 'touch',
      title: 'Touch point',
      ok: touch >= 0.05 && touch <= 0.6,
      severity: 'minor',
      good: 'Touched mid/lower chest',
      bad: touch < 0.05 ? 'Bar touching too high (toward your neck)' : 'Bar touching too low (toward your belly)',
      cue: touch < 0.05 ? 'Tuck elbows' : 'Touch higher',
      tip: touch < 0.05
        ? 'Bringing the bar down high, near the collarbones, usually means your elbows are flared out to 90°. Tuck them to ~45–70° and aim the bar at your lower sternum; it’s easier on your shoulders.'
        : 'The bar is landing low on your torso. Aim for the lower sternum / nipple line, with forearms close to vertical at the bottom.',
      value: `${(touch * 100).toFixed(0)}% of torso length below the shoulder`,
    });

    // Butt lifting off the bench.
    const hipBase = median((before.length ? before : frames.slice(0, 3)).map((f) => f.hip.y));
    const hipRise = Math.max(...[...frames, ...after].map((f) => hipBase - f.hip.y)) / torso(bot);
    checks.push({
      id: 'butt',
      title: 'Glutes on bench',
      ok: hipRise < 0.08,
      severity: 'major',
      good: 'Glutes stayed on the bench',
      bad: 'Butt came off the bench',
      cue: 'Butt down',
      tip: 'An arch is fine, but your glutes need to stay in contact with the bench. Push your feet into the floor toward your head (leg drive) rather than straight up. Lifting off is a sign the weight is too heavy for clean reps.',
      value: `hips rose ${(hipRise * 100).toFixed(0)}% of torso length`,
    });

    // Lockout.
    const top = after.length ? after : frames.slice(-3);
    const lockElbow = maxBy(top, elbow).value;
    checks.push({
      id: 'lockout',
      title: 'Lockout',
      ok: lockElbow >= 160,
      severity: 'minor',
      good: 'Full lockout',
      bad: 'Didn’t fully lock out',
      cue: 'Lock out',
      tip: 'Press until your elbows are straight with the bar stacked over your shoulders before starting the next rep.',
      value: `elbow ${lockElbow.toFixed(0)}° at the top`,
    });

    // Lockout position: bar should finish over the shoulder joint.
    const finish = median(top.map(barToward));
    checks.push({
      id: 'bar-path',
      title: 'Bar path',
      ok: Math.abs(finish) <= 0.2,
      severity: 'minor',
      good: 'Bar finished over your shoulders',
      bad: finish > 0.2 ? 'Bar finished over your chest, not your shoulders' : 'Bar finished behind your shoulders',
      cue: 'Press back',
      tip: 'A good bench bar path is a slight “J”: touch low on the chest, then press up and slightly back so the bar finishes over your shoulder joint. Watch the yellow trail in your recording.',
      value: `${(finish * 100).toFixed(0)}% of torso length from the shoulder`,
    });

    // Control on the way down.
    const ecc = (bot.t - frames[0].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Lowering',
      ok: ecc >= 0.6,
      severity: 'minor',
      good: 'Controlled lowering',
      bad: 'Dropping the bar too fast',
      cue: 'Control it',
      tip: 'Lower the bar under control (about 1–2s) and touch, don’t bounce. Controlling the eccentric keeps your shoulders safe and your touch point consistent.',
      value: `${ecc.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks);
  },
};
