import type { RepReport } from './types';

/** off = silent, count = numbers only, coach = numbers plus a rare cue. */
export type AudioMode = 'off' | 'count' | 'coach';

export type Sound = { kind: 'say'; text: string } | { kind: 'miss' };

/** Same major fault this many reps in a row before we mention it. */
const REPEATS_BEFORE_CUE = 2;

/**
 * Decides what is worth hearing mid-set. Everything else waits for the summary.
 *  - A good rep: just its number, the moment you lock out.
 *  - A half rep: a low tone and no number.
 *  - Coach mode: a cue only for a repeated major fault, only while you're
 *    pausing between reps, and at most once per fault per set.
 */
export class Coach {
  private count = 0;
  private alreadyCounted = false;
  private announcedReady = false;
  private streaks = new Map<string, number>();
  private cued = new Set<string>();

  constructor(private mode: AudioMode) {}

  /** The tracker sees the lifter in the start position. */
  onReady(): Sound[] {
    if (this.mode === 'off' || this.announcedReady) return [];
    this.announcedReady = true;
    return [{ kind: 'say', text: 'Ready' }];
  }

  /** A full rep just locked out (before lockout quality has been judged). */
  onLockout(): Sound[] {
    this.alreadyCounted = true;
    return this.number();
  }

  /** The rep has been fully judged. `resting` = still at the top. */
  onRep(rep: RepReport, resting: boolean): Sound[] {
    const out: Sound[] = [];
    if (!this.alreadyCounted) {
      if (rep.full) out.push(...this.number());
      else if (this.mode !== 'off') out.push({ kind: 'miss' });
    }
    this.alreadyCounted = false;

    for (const c of rep.checks) {
      const failed = !c.ok && c.severity === 'major';
      this.streaks.set(c.id, failed ? (this.streaks.get(c.id) ?? 0) + 1 : 0);
    }
    if (this.mode === 'coach' && resting) {
      const due = rep.checks.find((c) => (this.streaks.get(c.id) ?? 0) >= REPEATS_BEFORE_CUE && !this.cued.has(c.id));
      if (due) {
        this.cued.add(due.id);
        out.push({ kind: 'say', text: due.cue });
      }
    }
    return out;
  }

  private number(): Sound[] {
    this.count++;
    return this.mode === 'off' ? [] : [{ kind: 'say', text: String(this.count) }];
  }
}
