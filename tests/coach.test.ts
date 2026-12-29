import { describe, expect, it } from 'vitest';
import { Coach, type AudioMode, type Sound } from '../src/analysis/coach';
import { SetSession } from '../src/analysis/session';
import { pullup } from '../src/analysis/pullup';
import { squat } from '../src/analysis/squat';
import type { Body } from '../src/pose/body';
import { makeSet, pullupPose, squatPose, toLandmarks, type SetOpts, type SquatFaults } from './synth';

const text = (s: Sound) => (s.kind === 'say' ? s.text : '(beep)');

/** Plays a whole set through the same calls main.ts makes, logging what is heard and when. */
function hear(mode: AudioMode, frames: Body[], analyzer = squat) {
  const session = new SetSession(analyzer);
  const coach = new Coach(mode);
  const heard: { t: number; text: string }[] = [];
  const log = (t: number, sounds: Sound[]) => heard.push(...sounds.map((s) => ({ t, text: text(s) })));
  const judged: number[] = [];
  for (const b of frames) {
    const f = session.push(toLandmarks(b, 1000, 1000), b.t, 1000, 1000);
    if (session.reps.phase === 'top') log(b.t, coach.onReady());
    if (f.lockedOut) log(b.t, coach.onLockout());
    if (f.rep) {
      judged.push(b.t);
      log(b.t, coach.onRep(f.rep, f.resting));
    }
  }
  return { words: heard.map((h) => h.text), heard, judged };
}
const set = (f: SquatFaults = {}, o: SetOpts = {}) => makeSet(squatPose(f), { reps: 4, ...o });

describe('mid-set audio', () => {
  it('only counts on a clean set', () => {
    expect(hear('count', set()).words).toEqual(['Ready', '1', '2', '3', '4']);
    expect(hear('coach', set()).words).toEqual(['Ready', '1', '2', '3', '4']);
  });

  it('says the number at lockout, before the rep has been fully judged', () => {
    const { heard, judged } = hear('count', set());
    const one = heard.find((h) => h.text === '1')!;
    expect(judged[0] - one.t).toBeGreaterThan(300);
  });

  it('beeps instead of counting half reps', () => {
    expect(hear('count', set({ bottomThigh: 35 })).words).toEqual(['Ready', '(beep)', '(beep)', '(beep)', '(beep)']);
  });

  it('never speaks a minor fault', () => {
    expect(hear('coach', set({ bottomThigh: 12 })).words).toEqual(['Ready', '1', '2', '3', '4']);
  });

  it('coaches a repeated major fault once, after the second rep', () => {
    expect(hear('coach', set({ heelLift: 40 })).words).toEqual(['Ready', '1', '2', 'Heels down', '3', '4']);
    expect(hear('count', set({ heelLift: 40 })).words).not.toContain('Heels down');
  });

  it('does not talk over continuous reps', () => {
    expect(hear('coach', set({ heelLift: 40 }, { hold: 0.05 })).words).not.toContain('Heels down');
  });

  it('counts pull-ups from the hang without false beeps', () => {
    expect(hear('count', makeSet(pullupPose(), { reps: 3 }), pullup).words).toEqual(['Ready', '1', '2', '3']);
    expect(hear('count', makeSet(pullupPose({ topGap: 200 }), { reps: 2 }), pullup).words).toEqual(['Ready', '(beep)', '(beep)']);
  });

  it('is silent when off', () => {
    expect(hear('off', set({ bottomThigh: 35 })).words).toEqual([]);
  });
});
