import type { Body } from '../pose/body';
import { angle, dist, distToLine, leanFromVertical, maxBy, median, minBy } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const hip = (b: Body) => angle(b.shoulder, b.hip, b.knee);
const knee = (b: Body) => angle(b.hip, b.knee, b.ankle);
const lean = (b: Body) => leanFromVertical(b.hip, b.shoulder, b.footDir);

/** How far the wrist (≈ bar) is from the front of the leg, in thigh lengths. */
function barGap(b: Body): number {
  const thighLen = Math.max(dist(b.hip, b.knee), 1);
  // Above the knee, compare to the thigh line; below it, to the shin line.
  const d = b.wrist.y < b.knee.y ? distToLine(b.wrist, b.hip, b.knee) : distToLine(b.wrist, b.knee, b.ankle);
  return d / thighLen;
}

export const rdl: Analyzer = {
  id: 'rdl',
  name: 'RDL',
  joints: ['shoulder', 'wrist', 'hip', 'knee', 'ankle'],
  barJoint: 'wrist',
  setup: [
    'Put the phone side-on, about 2–3 m away, at roughly hip height.',
    'Whole body and the bar in frame.',
    'Stand side-on so the camera sees your hip hinge in profile.',
  ],
  thresholds: { start: 150, end: 160 },
  signal: hip,

  live(b) {
    return [
      { label: 'Hip', value: `${hip(b).toFixed(0)}°` },
      { label: 'Knee', value: `${knee(b).toFixed(0)}°` },
      { label: 'Bar gap', value: `${(barGap(b) * 100).toFixed(0)}%` },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, before, after } = rep;
    const bot = frames[bottom];
    const checks: Check[] = [];
    const thighLen = Math.max(dist(bot.hip, bot.knee), 1);

    // Range of motion: how far the hips hinged.
    const minHip = hip(bot);
    const full = minHip <= 120;
    checks.push({
      id: 'rom',
      title: 'Hinge depth',
      ok: minHip <= 110,
      severity: minHip > 120 ? 'major' : 'minor',
      good: 'Good hinge depth',
      bad: minHip > 120 ? 'Half rep: barely hinged' : 'Could hinge a little deeper',
      cue: 'Hips back',
      tip: 'Push your hips back until you feel a strong hamstring stretch, usually with the bar around mid-shin. Only go as deep as you can while keeping your back flat; depth should come from your hips, not your spine.',
      value: `hip angle ${minHip.toFixed(0)}° at the bottom`,
    });

    // Knees: should stay softly bent and roughly fixed. Big bend = squatting it.
    const kneeBase = median((before.length ? before : frames.slice(0, 3)).map(knee));
    const kneeBot = minBy(frames, knee).value;
    const kneeDrop = kneeBase - kneeBot;
    checks.push({
      id: 'knees',
      title: 'Knee bend',
      ok: kneeBot >= 135 && kneeDrop < 25,
      severity: kneeBot < 120 ? 'major' : 'minor',
      good: 'Knees stayed soft and fixed',
      bad: 'Bending your knees too much (squatting it)',
      cue: 'Hips back',
      tip: 'Set a slight knee bend at the top and keep it. If your knees keep bending as you go down, the movement turns into a squat and your hamstrings stop doing the work. Think “push the hips back to the wall behind you”.',
      value: `knee ${kneeBot.toFixed(0)}° at the bottom (${kneeDrop.toFixed(0)}° more bend than standing)`,
    });

    // Hips travel back (vs. just bending over).
    const facing = bot.footDir;
    const hipBackTop = median((before.length ? before : frames.slice(0, 3)).map((f) => (f.hip.x - f.ankle.x) * facing));
    const hipBack = (hipBackTop - (bot.hip.x - bot.ankle.x) * facing) / thighLen;
    checks.push({
      id: 'hips-back',
      title: 'Hips back',
      ok: hipBack >= 0.15,
      severity: 'minor',
      good: 'Hips drove back',
      bad: 'Bending over instead of pushing hips back',
      cue: 'Hips back',
      tip: 'An RDL is a hinge: your hips should travel back while your shins stay roughly vertical. If your hips stay over your heels you’re mostly bending at the waist, which loads your lower back instead of your hamstrings and glutes.',
      value: `hips moved back ${(hipBack * 100).toFixed(0)}% of thigh length`,
    });

    // Bar path: stays close to the legs.
    const gap = maxBy(frames, barGap).value;
    checks.push({
      id: 'bar-path',
      title: 'Bar path',
      ok: gap <= 0.5,
      severity: gap > 0.7 ? 'major' : 'minor',
      good: 'Bar stayed close to your legs',
      bad: 'Bar drifted away from your legs',
      cue: 'Bar close',
      tip: 'Keep the bar dragging down your thighs and shins. When it floats forward it puts much more load on your lower back. Engage your lats (“bend the bar”, “armpits to hips”).',
      value: `${(gap * 100).toFixed(0)}% of thigh length away at worst`,
    });

    // Lockout: hips fully extended, without leaning back.
    const top = after.length ? after : frames.slice(-3);
    const lockHip = maxBy(top, hip).value;
    const backLean = -minBy(top, lean).value; // positive = leaning backward
    checks.push({
      id: 'lockout',
      title: 'Lockout',
      ok: lockHip >= 165 && backLean <= 10,
      severity: 'minor',
      good: 'Clean lockout',
      bad: backLean > 10 ? 'Leaning back at the top' : 'Didn’t fully extend your hips',
      cue: backLean > 10 ? 'Don’t lean back' : 'Squeeze glutes',
      tip: 'Finish by squeezing your glutes so you stand tall, stacked, with hips fully extended. Don’t lean back past vertical; that just compresses your lower back.',
      value: `hip ${lockHip.toFixed(0)}°, ${backLean > 0 ? `${backLean.toFixed(0)}° back` : 'upright'}`,
    });

    // Eccentric tempo: RDLs are best done slow on the way down.
    const ecc = (bot.t - frames[0].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Lowering speed',
      ok: ecc >= 1.0,
      severity: 'minor',
      good: 'Controlled lowering',
      bad: 'Lowering too fast',
      cue: 'Slow down',
      tip: 'Take around 2 seconds on the way down. The slow stretch under load is where RDLs build hamstrings, and it keeps the bar path tighter.',
      value: `${ecc.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks);
  },
};
