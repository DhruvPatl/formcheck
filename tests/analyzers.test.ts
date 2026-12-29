import { describe, expect, it } from 'vitest';
import { bench } from '../src/analysis/bench';
import { dip } from '../src/analysis/dip';
import { chinClearance, pullup } from '../src/analysis/pullup';
import { pushup } from '../src/analysis/pushup';
import { DEFAULT_TRACKER, RepTracker } from '../src/analysis/repTracker';
import { rdl } from '../src/analysis/rdl';
import { SetSession } from '../src/analysis/session';
import { squat } from '../src/analysis/squat';
import { summarize } from '../src/analysis/summary';
import type { Analyzer, RepReport } from '../src/analysis/types';
import type { Body } from '../src/pose/body';
import { benchPose, dipPose, makeSet, pullupPose, pushupPose, rdlPose, squatPose, toLandmarks, type SetOpts } from './synth';

function run(a: Analyzer, frames: Body[]): RepReport[] {
  const tracker = new RepTracker((b) => a.signal(b), { ...DEFAULT_TRACKER, ...a.thresholds });
  const out: RepReport[] = [];
  for (const f of frames) {
    const w = tracker.push(f);
    if (w) out.push(a.evaluate(w));
  }
  const last = tracker.flush();
  if (last) out.push(a.evaluate(last));
  return out;
}

const failing = (r: RepReport) => r.checks.filter((c) => !c.ok).map((c) => c.id);
const check = (r: RepReport, id: string) => r.checks.find((c) => c.id === id)!;

describe('squat', () => {
  it('counts clean reps and passes every check', () => {
    const reps = run(squat, makeSet(squatPose()));
    expect(reps).toHaveLength(5);
    for (const r of reps) {
      expect(failing(r)).toEqual([]);
      expect(r.full).toBe(true);
      expect(r.score).toBe(100);
    }
  });

  it('flags half reps above parallel', () => {
    const reps = run(squat, makeSet(squatPose({ bottomThigh: 35 })));
    expect(reps).toHaveLength(5);
    expect(reps.every((r) => !r.full)).toBe(true);
    expect(check(reps[0], 'depth')).toMatchObject({ ok: false, severity: 'major' });
    expect(reps[0].cue).toBe('Sit deeper');
  });

  it('flags slightly-above-parallel as minor but still a full rep', () => {
    const [r] = run(squat, makeSet(squatPose({ bottomThigh: 12 }), { reps: 1 }));
    expect(r.full).toBe(true);
    expect(check(r, 'depth')).toMatchObject({ ok: false, severity: 'minor' });
  });

  it('flags hips shooting up out of the hole', () => {
    const [r] = run(squat, makeSet(squatPose({ hipsShootUp: 35 }), { reps: 1 }));
    expect(check(r, 'hips-rise')).toMatchObject({ ok: false, severity: 'major' });
  });

  it('flags heels lifting', () => {
    const [r] = run(squat, makeSet(squatPose({ heelLift: 30 }), { reps: 1 }));
    expect(check(r, 'heels').ok).toBe(false);
  });

  it('flags dive-bombing the descent', () => {
    const [r] = run(squat, makeSet(squatPose(), { reps: 1, down: 0.4 }));
    expect(check(r, 'tempo').ok).toBe(false);
  });

  it('does not count a rep that started before the lifter was standing', () => {
    const frames = makeSet(squatPose(), { reps: 3 });
    // Drop the standing lead-in and the first half of rep 1: we join mid-rep.
    const reps = run(squat, frames.slice(36 + 40));
    expect(reps).toHaveLength(2);
  });
});

describe('rdl', () => {
  it('passes a clean hinge', () => {
    const reps = run(rdl, makeSet(rdlPose(), { down: 2, up: 1.2 }));
    expect(reps).toHaveLength(5);
    for (const r of reps) expect(failing(r)).toEqual([]);
  });

  it('catches squatting the RDL', () => {
    const [r] = run(rdl, makeSet(rdlPose({ squatIt: true }), { reps: 1, down: 2 }));
    expect(check(r, 'knees')).toMatchObject({ ok: false, severity: 'major' });
  });

  it('catches the bar drifting away from the legs', () => {
    const [r] = run(rdl, makeSet(rdlPose({ barDrift: 150 }), { reps: 1, down: 2 }));
    expect(check(r, 'bar-path').ok).toBe(false);
    expect(r.cue).toBe('Bar close');
  });

  it('flags a fast eccentric', () => {
    const [r] = run(rdl, makeSet(rdlPose(), { reps: 1, down: 0.6 }));
    expect(check(r, 'tempo').ok).toBe(false);
  });
});

describe('bench', () => {
  it('passes clean touch-and-go reps', () => {
    const reps = run(bench, makeSet(benchPose()));
    expect(reps).toHaveLength(5);
    for (const r of reps) {
      expect(failing(r)).toEqual([]);
      expect(r.full).toBe(true);
    }
  });

  it('flags half reps', () => {
    const reps = run(bench, makeSet(benchPose({ bottomHeight: 200 })));
    expect(reps.every((r) => !r.full)).toBe(true);
    expect(reps[0].cue).toBe('Touch chest');
  });

  it('flags the butt coming off the bench', () => {
    const [r] = run(bench, makeSet(benchPose({ buttLift: 40 }), { reps: 1 }));
    expect(check(r, 'butt')).toMatchObject({ ok: false, severity: 'major' });
  });

  it('does not count the unrack as a rep', () => {
    // Lifter lies under the bar with bent arms, then unracks to lockout and does 3 reps.
    const unrack = makeSet(benchPose(), { reps: 1, lead: 1, down: 0.01, pause: 1.5, up: 1, hold: 0 } as SetOpts);
    const sliced = unrack.slice(unrack.findIndex((f) => f.t > 1000)); // start from bent arms
    const reps = makeSet(benchPose(), { reps: 3 }).map((f) => ({ ...f, t: f.t + sliced[sliced.length - 1].t + 33 }));
    expect(run(bench, [...sliced, ...reps])).toHaveLength(3);
  });
});

describe('push-up', () => {
  const opts = { down: 0.9, up: 0.7 };

  it('passes clean reps', () => {
    const reps = run(pushup, makeSet(pushupPose(), opts));
    expect(reps).toHaveLength(5);
    for (const r of reps) {
      expect(failing(r)).toEqual([]);
      expect(r.full).toBe(true);
    }
  });

  it('flags half reps', () => {
    const reps = run(pushup, makeSet(pushupPose({ bottomHeight: 230 }), opts));
    expect(reps).toHaveLength(5);
    expect(reps.every((r) => !r.full)).toBe(true);
    expect(reps[0].cue).toBe('Chest down');
  });

  it('flags sagging hips (major when bad)', () => {
    const [mild] = run(pushup, makeSet(pushupPose({ hipSag: 60 }), { ...opts, reps: 1 }));
    expect(check(mild, 'hips')).toMatchObject({ ok: false, severity: 'minor', cue: 'Squeeze glutes' });
    const [bad] = run(pushup, makeSet(pushupPose({ hipSag: 100 }), { ...opts, reps: 1 }));
    expect(check(bad, 'hips')).toMatchObject({ ok: false, severity: 'major' });
  });

  it('flags piked hips', () => {
    const [r] = run(pushup, makeSet(pushupPose({ hipSag: -90 }), { ...opts, reps: 1 }));
    expect(check(r, 'hips')).toMatchObject({ ok: false, cue: 'Hips down' });
  });

  it('flags a dropping head and hands too far forward', () => {
    const [r] = run(pushup, makeSet(pushupPose({ headDrop: 120, handsForward: 150 }), { ...opts, reps: 1 }));
    expect(check(r, 'head').ok).toBe(false);
    expect(check(r, 'hands')).toMatchObject({ ok: false, bad: 'Hands too far forward' });
  });
});

describe('dip', () => {
  it('passes clean reps', () => {
    const reps = run(dip, makeSet(dipPose()));
    expect(reps).toHaveLength(5);
    for (const r of reps) {
      expect(failing(r)).toEqual([]);
      expect(r.full).toBe(true);
    }
  });

  it('flags half reps above parallel', () => {
    const reps = run(dip, makeSet(dipPose({ bottomHeight: 220 })));
    expect(reps).toHaveLength(5);
    expect(reps.every((r) => !r.full)).toBe(true);
    expect(reps[0].cue).toBe('Go deeper');
  });

  it('flags swinging', () => {
    const [r] = run(dip, makeSet(dipPose({ swing: 80 }), { reps: 1 }));
    expect(check(r, 'swing').ok).toBe(false);
  });
});

describe('pull-up', () => {
  // These tests exercise chinClearance() in src/analysis/pullup.ts.
  it('counts strict reps with the chin over the bar', () => {
    const reps = run(pullup, makeSet(pullupPose()));
    expect(reps).toHaveLength(5);
    for (const r of reps) {
      expect(failing(r)).toEqual([]);
      expect(r.full).toBe(true);
    }
  });

  it('calls half reps when the chin stays well below the bar', () => {
    const reps = run(pullup, makeSet(pullupPose({ topGap: 200 })));
    expect(reps).toHaveLength(5);
    expect(reps.every((r) => !r.full)).toBe(true);
    expect(check(reps[0], 'chin')).toMatchObject({ ok: false, severity: 'major' });
  });

  it('treats a near miss as minor and still counts it', () => {
    const [r] = run(pullup, makeSet(pullupPose({ topGap: 80 }), { reps: 1 }));
    expect(check(r, 'chin')).toMatchObject({ ok: false, severity: 'minor' });
    expect(r.full).toBe(true);
  });

  it('is not fooled by the mouth only reaching wrist height', () => {
    // Mouth level with the wrists: the chin is still well under the bar.
    const [r] = run(pullup, makeSet(pullupPose({ topGap: 120 }), { reps: 1 }));
    expect(r.full).toBe(false);
  });

  it('gives the same answer at any camera distance', () => {
    const near = makeSet(pullupPose(), { reps: 1 })[60];
    const half = Object.fromEntries(
      Object.entries(near).map(([k, v]) => [k, typeof v === 'object' ? { ...v, x: v.x / 2, y: v.y / 2 } : v]),
    ) as unknown as Body;
    expect(chinClearance(half)).toBeCloseTo(chinClearance(near));
  });

  it('does not accuse you of a half rep when your face is hidden', () => {
    const frames = makeSet(pullupPose(), { reps: 1 }).map((f) => ({ ...f, mouth: { ...f.mouth, v: 0.2 } }));
    const [r] = run(pullup, frames);
    expect(check(r, 'chin')).toMatchObject({ ok: false, severity: 'info' });
    expect(r.full).toBe(true);
    expect(r.score).toBe(100);
  });

  it('does not count the jump up to the bar as a rep', () => {
    // Arrive at the bar with bent arms (jumped up), settle into a hang, then 3 reps.
    const jump = makeSet(pullupPose(), { reps: 1, lead: 0.01, down: 0.01, pause: 0.5, up: 1, hold: 0 });
    const reps = makeSet(pullupPose(), { reps: 3 }).map((f) => ({ ...f, t: f.t + jump[jump.length - 1].t + 33 }));
    expect(run(pullup, [...jump.slice(jump.findIndex((f) => f.t > 20)), ...reps])).toHaveLength(3);
  });

  it('flags not reaching a full hang, kipping, and reports the pull as the concentric', () => {
    const [r] = run(pullup, makeSet(pullupPose({ hangDistance: 322, swing: 80 }), { reps: 1, down: 0.8, up: 1.5 }));
    expect(check(r, 'hang').ok).toBe(false);
    expect(check(r, 'swing').ok).toBe(false);
    // makeSet's "down" phase is the pull for a pull-up (0.8s), "up" is the lowering (1.5s).
    expect(r.concentric).toBeLessThan(r.eccentric);
  });
});

describe('summary', () => {
  it('ranks repeated major faults first and lists strengths', () => {
    const good = run(squat, makeSet(squatPose(), { reps: 2 }));
    const bad = run(squat, makeSet(squatPose({ heelLift: 30, bottomThigh: 12 }), { reps: 3 }));
    const reports = [...good, ...bad].map((r, i) => ({ ...r, index: i + 1 }));
    const s = summarize('squat', reports);
    expect(s.reps).toBe(5);
    expect(s.fixes[0].id).toBe('heels');
    expect(s.fixes[0].reps).toEqual([3, 4, 5]);
    expect(s.strengths).toContain('Chest and hips rose together');
    expect(s.strengths).not.toContain('Heels stayed down');
  });

  it('reports slowdown across the set', () => {
    const reports = [0.8, 0.8, 0.9, 1.3].map((c, i) => ({
      index: i + 1, full: true, score: 100, checks: [], eccentric: 1, concentric: c,
    }));
    expect(summarize('bench', reports).slowdown).toBeCloseTo(0.625);
  });
});

describe('SetSession end to end', () => {
  it('smooths raw landmarks, picks the visible side and counts reps', () => {
    const session = new SetSession(squat);
    let reps = 0;
    for (const b of makeSet(squatPose(), { reps: 3 })) {
      const r = session.push(toLandmarks(b, 1000, 1000), b.t, 1000, 1000);
      if (r.rep) reps++;
      expect(r.warning).toBeNull();
    }
    const summary = session.finish();
    expect(reps + (summary!.reps - reps)).toBe(3);
    expect(summary!.fullReps).toBe(3);
    expect(summary!.fixes.filter((f) => f.severity === 'major')).toEqual([]);
  });

  it('warns when key joints are out of frame', () => {
    const session = new SetSession(squat);
    const b = makeSet(squatPose(), { reps: 1 })[0];
    const lms = toLandmarks(b, 1000, 1000);
    lms[27].visibility = 0.1; lms[28].visibility = 0.1; // ankles
    expect(session.push(lms, 0, 1000, 1000).warning).toMatch(/ankle/);
  });
});

describe('summary wording', () => {
  it('separates half reps from near-misses on the same check', () => {
    const near = run(squat, makeSet(squatPose({ bottomThigh: 12 }), { reps: 2 }));
    const half = run(squat, makeSet(squatPose({ bottomThigh: 35 }), { reps: 1 }));
    const s = summarize('squat', [...near, ...half].map((r, i) => ({ ...r, index: i + 1 })));
    const depth = s.fixes.find((f) => f.id === 'depth')!;
    expect(depth.bad).toBe('Depth');
    expect(depth.groups).toEqual([
      { bad: 'Just above parallel', reps: [1, 2] },
      { bad: 'Half rep: well above parallel', reps: [3] },
    ]);
  });
});
