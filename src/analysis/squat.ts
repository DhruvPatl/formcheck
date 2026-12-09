import type { Body } from '../pose/body';
import { angle, dist, elevation, leanFromVertical, maxBy, median } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const knee = (b: Body) => angle(b.hip, b.knee, b.ankle);
const hipAngle = (b: Body) => angle(b.shoulder, b.hip, b.knee);
/** Thigh angle above horizontal: >0 = hip above knee (above parallel). */
const thigh = (b: Body) => elevation(b.hip, b.knee);
const lean = (b: Body) => leanFromVertical(b.hip, b.shoulder, b.footDir);

export const squat: Analyzer = {
  id: 'squat',
  name: 'Squat',
  joints: ['shoulder', 'hip', 'knee', 'ankle', 'heel', 'toe'],
  barJoint: 'shoulder',
  setup: [
    'Put the phone side-on, about 2–3 m away, at roughly hip height.',
    'Whole body in frame, feet included, with a little room above your head.',
    'Stand side-on to the camera, not facing it.',
  ],
  thresholds: { start: 150, end: 160 },
  signal: knee,

  live(b) {
    const t = thigh(b);
    return [
      { label: 'Knee', value: `${knee(b).toFixed(0)}°` },
      { label: 'Depth', value: t <= 0 ? `${(-t).toFixed(0)}° below parallel` : `${t.toFixed(0)}° above parallel` },
      { label: 'Torso', value: `${lean(b).toFixed(0)}°` },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, before, after } = rep;
    const bot = frames[bottom];
    const checks: Check[] = [];

    // Depth: hip joint vs knee joint at the deepest frame.
    // Slightly generous (+5°) since the hip landmark sits a bit above the crease.
    const depth = Math.min(...frames.map(thigh));
    const full = depth <= 20;
    checks.push({
      id: 'depth',
      title: 'Depth',
      ok: depth <= 5,
      severity: depth > 20 ? 'major' : 'minor',
      good: 'Hit parallel or deeper',
      bad: depth > 20 ? 'Half rep: well above parallel' : 'Just above parallel',
      cue: 'Sit deeper',
      tip: 'Sit down until your hip crease is level with or below the top of your knee. If you can’t get there without your lower back rounding or heels lifting, work on ankle/hip mobility or try a slightly wider stance.',
      value: depth <= 0 ? `${(-depth).toFixed(0)}° below parallel` : `${depth.toFixed(0)}° above parallel`,
    });

    // Hips shooting up: torso leans further forward early in the ascent
    // than it was at the bottom ("good-morning squat").
    const ascent = frames.slice(bottom);
    const kBot = knee(bot);
    const kTop = knee(frames[frames.length - 1]);
    const early = ascent.filter((f) => knee(f) <= kBot + (kTop - kBot) * 0.6);
    const leanBot = lean(bot);
    const leanGain = Math.max(0, maxBy(early.length ? early : [bot], lean).value - leanBot);
    checks.push({
      id: 'hips-rise',
      title: 'Drive out of the hole',
      ok: leanGain < 10,
      severity: leanGain >= 20 ? 'major' : 'minor',
      good: 'Chest and hips rose together',
      bad: 'Hips shot up before your chest',
      cue: 'Chest up',
      tip: 'Your hips rose faster than your shoulders, turning the squat into a good morning and loading your lower back. Think “drive your upper back into the bar” as you come up. Often a sign the weight is heavy for your quads; paused squats help.',
      value: `torso tipped ${leanGain.toFixed(0)}° forward on the way up`,
    });

    // Forward lean at the bottom (informational unless extreme).
    checks.push({
      id: 'lean',
      title: 'Torso angle',
      ok: leanBot <= 60,
      severity: 'minor',
      good: 'Torso angle under control',
      bad: 'Leaning far forward at the bottom',
      cue: 'Chest up',
      tip: 'Some forward lean is normal (more for low-bar), but past ~60° the bar tends to drift forward of your midfoot. Brace harder before you descend and keep your upper back tight.',
      value: `${leanBot.toFixed(0)}° from vertical at the bottom`,
    });

    // Heels: heel rising relative to its standing position.
    const shin = dist(bot.knee, bot.ankle);
    const heelBase = median((before.length ? before : frames.slice(0, 3)).map((f) => f.heel.y));
    const heelLift = Math.max(...frames.map((f) => heelBase - f.heel.y)) / shin;
    checks.push({
      id: 'heels',
      title: 'Heels',
      ok: heelLift < 0.08,
      severity: 'major',
      good: 'Heels stayed down',
      bad: 'Heels came off the floor',
      cue: 'Heels down',
      tip: 'Your weight shifted onto your toes. Keep pressure through your whole foot (think “tripod foot”). Limited ankle mobility is the usual cause; squat shoes or a small heel wedge help while you work on it.',
      value: `${(heelLift * 100).toFixed(0)}% of shin length`,
    });

    // Bar (≈ shoulders) over midfoot at the bottom.
    const footLen = Math.max(dist(bot.heel, bot.toe), 1);
    const drift = maxBy(frames, (f) => {
      const mid = (f.heel.x + f.toe.x) / 2;
      return Math.abs(f.shoulder.x - mid);
    });
    const driftFeet = drift.value / footLen;
    checks.push({
      id: 'balance',
      title: 'Bar over midfoot',
      ok: driftFeet <= 0.6,
      severity: 'minor',
      good: 'Bar stayed over midfoot',
      bad: 'Bar drifted off your midfoot',
      cue: 'Stay balanced',
      tip: 'The most efficient squat keeps the bar over the middle of your foot the whole way. Drifting forward usually comes from leaning over; drifting back from sitting back too far. Film a set and watch the yellow bar-path line.',
      value: `${driftFeet.toFixed(1)} foot-lengths off at worst`,
    });

    // Lockout: actually standing up between reps.
    const top = after.length ? after : frames.slice(-3);
    const lockKnee = maxBy(top, knee).value;
    const lockHip = maxBy(top, hipAngle).value;
    checks.push({
      id: 'lockout',
      title: 'Lockout',
      ok: lockKnee >= 165 && lockHip >= 160,
      severity: 'minor',
      good: 'Stood all the way up',
      bad: 'Didn’t fully stand up',
      cue: 'Stand tall',
      tip: 'Finish each rep by standing tall with hips and knees fully extended before starting the next one.',
      value: `knee ${lockKnee.toFixed(0)}°, hip ${lockHip.toFixed(0)}°`,
    });

    // Control on the way down.
    const ecc = (bot.t - frames[0].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Descent',
      ok: ecc >= 0.7,
      severity: 'minor',
      good: 'Controlled descent',
      bad: 'Dropped into the hole too fast',
      cue: 'Control it',
      tip: 'Take about 1–2 seconds on the way down. Dive-bombing makes it harder to stay tight and hit consistent depth.',
      value: `${ecc.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks);
  },
};
