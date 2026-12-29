import type { Body } from '../pose/body';
import { angle, dist, maxBy, minBy } from '../pose/geometry';
import { buildReport, type Analyzer, type Check, type RepWindow } from './types';

const elbow = (b: Body) => angle(b.shoulder, b.elbow, b.wrist);
export const torso = (b: Body) => Math.max(dist(b.shoulder, b.hip), 1);
/** Hips relative to the hands (the bar), in torso lengths, for spotting kipping. */
const hipSwing = (b: Body) => (b.hip.x - b.wrist.x) / torso(b);

// Neither the chin nor the bar is a tracked point, so both are estimated from
// the nearest landmark. In torso lengths (~50 cm on an adult):
const CHIN_BELOW_MOUTH = 0.08; // ~4 cm
const BAR_ABOVE_WRIST = 0.1; // ~5 cm: the hand wraps over the bar, the wrist hangs below it

/**
 * How high the chin is relative to the bar at one frame, in torso lengths.
 * > 0 means the chin is above the bar. NaN if the face isn't visible.
 */
export function chinClearance(b: Body): number {
  if (b.mouth.v < 0.5) return NaN;
  const mouthAboveWrist = (b.wrist.y - b.mouth.y) / torso(b); // y grows downward
  return mouthAboveWrist - CHIN_BELOW_MOUTH - BAR_ABOVE_WRIST;
}

export const pullup: Analyzer = {
  id: 'pullup',
  name: 'Pull-up',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  barJoint: 'shoulder',
  setup: [
    'Put the phone side-on to the bar, 2–3 m away, roughly at chest height.',
    'Your hands on the bar and your hips need to stay in frame the whole time.',
    'Start each set from a dead hang, arms straight.',
  ],
  // Elbow angle: straight in the hang, bent at the top. The tracker arms in the
  // hang, so jumping up to grab the bar never counts as a rep.
  thresholds: { start: 135, end: 145 },
  signal: elbow,

  live(b) {
    const c = chinClearance(b);
    return [
      { label: 'Elbow', value: `${elbow(b).toFixed(0)}°` },
      { label: 'Chin', value: Number.isFinite(c) ? (c >= 0 ? 'over bar' : `${(-c * 100).toFixed(0)}% below`) : '–' },
    ];
  },

  evaluate(rep: RepWindow) {
    const { frames, bottom, after } = rep;
    const checks: Check[] = [];

    // Chin over the bar at the top of the pull.
    const best = maxBy(frames, chinClearance).value;
    const chin = !Number.isFinite(best) ? 'unknown' : best >= 0 ? 'over' : best >= -0.1 ? 'close' : 'short';
    checks.push({
      id: 'chin',
      title: 'Chin over bar',
      ok: chin === 'over',
      // Can't see the face: say so, but don't call it a half rep.
      severity: chin === 'unknown' ? 'info' : chin === 'close' ? 'minor' : 'major',
      good: 'Chin cleared the bar',
      bad:
        chin === 'unknown'
          ? 'Couldn’t see your face to check your chin'
          : chin === 'close'
            ? 'Chin just short of the bar'
            : 'Half rep: chin well below the bar',
      cue: 'Chin over',
      tip: chin === 'unknown'
        ? 'Move the phone so your arm or the bar doesn’t cover your face at the top. Until then, these reps are counted without checking your chin.'
        : 'Pull until your chin clears the bar on every rep. Think “elbows down to your back pockets” and lead with your chest, not your chin. Craning your neck up doesn’t count.',
      value: Number.isFinite(best) ? `${best >= 0 ? 'cleared by' : 'short by'} ${(Math.abs(best) * 100).toFixed(0)}% of torso length` : 'couldn’t see your head',
    });

    // Full dead hang between reps.
    const top = after.length ? after : frames.slice(-3);
    const hang = maxBy(top, elbow).value;
    const full = chin !== 'short' && hang >= 150;
    checks.push({
      id: 'hang',
      title: 'Full hang',
      ok: hang >= 160,
      severity: hang < 150 ? 'major' : 'minor',
      good: 'Full dead hang at the bottom',
      bad: hang < 150 ? 'Half rep: not straightening your arms at the bottom' : 'Not quite a full hang',
      cue: 'Arms straight',
      tip: 'Lower all the way until your arms are straight before the next rep. Cutting the bottom short is the most common way pull-up numbers get inflated.',
      value: `elbow ${hang.toFixed(0)}° at the bottom`,
    });

    // Kipping / swinging.
    const swing = maxBy(frames, hipSwing).value - minBy(frames, hipSwing).value;
    checks.push({
      id: 'swing',
      title: 'Body control',
      ok: swing <= 0.35,
      severity: 'minor',
      good: 'Strict, no kipping',
      bad: 'Kipping or swinging',
      cue: 'Stay strict',
      tip: 'Your hips swung during the rep, so momentum did part of the work. Squeeze your glutes, keep your legs together slightly in front of you (a hollow body) and pull straight up.',
      value: `hips moved ${(swing * 100).toFixed(0)}% of torso length`,
    });

    // Control on the way down (top of the pull -> hang).
    const down = (frames[frames.length - 1].t - frames[bottom].t) / 1000;
    checks.push({
      id: 'tempo',
      title: 'Lowering',
      ok: down >= 0.5,
      severity: 'minor',
      good: 'Controlled on the way down',
      bad: 'Dropping down too fast',
      cue: 'Slow down',
      tip: 'Lower yourself over about a second instead of dropping. The lowering builds a lot of pulling strength, and dropping into the hang is hard on your elbows and shoulders.',
      value: `${down.toFixed(1)}s down`,
    });

    return buildReport(rep, full, checks, { concentricFirst: true });
  },
};
