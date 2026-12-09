import type { Check, ExerciseId, RepReport, Severity } from './types';

export interface Fix {
  id: string;
  title: string;
  bad: string;
  tip: string;
  cue: string;
  severity: Severity;
  reps: number[];
  /** Reps grouped by what exactly went wrong (e.g. "half rep" vs "just above parallel"). */
  groups: { bad: string; reps: number[] }[];
}

export interface SetSummary {
  exercise: ExerciseId;
  date: string;
  reps: number;
  fullReps: number;
  halfReps: number[];
  avgScore: number;
  strengths: string[];
  fixes: Fix[];
  /** How much slower the last rep's concentric was vs. the fastest early rep (0.4 = 40%). */
  slowdown: number | null;
  avgEccentric: number;
  avgConcentric: number;
  repReports: RepReport[];
}

const WEIGHT: Record<Severity, number> = { major: 3, minor: 1, info: 0 };

/** Rolls rep-by-rep checks into "what you did well" and "what to fix", ranked by impact. */
export function summarize(exercise: ExerciseId, reports: RepReport[]): SetSummary {
  const n = reports.length;
  const byId = new Map<string, Check[]>();
  for (const r of reports) for (const c of r.checks) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);

  const strengths: string[] = [];
  const fixes: Fix[] = [];
  for (const [id, cs] of byId) {
    const failing = cs.map((c, i) => ({ c, rep: reports[i].index })).filter((x) => !x.c.ok);
    if (n > 0 && (cs.length - failing.length) / cs.length >= 0.8) strengths.push(cs[0].good);
    if (failing.length) {
      const worst = failing.reduce((a, b) => (WEIGHT[b.c.severity] > WEIGHT[a.c.severity] ? b : a)).c;
      const groups: Fix['groups'] = [];
      for (const { c, rep } of failing) {
        const g = groups.find((x) => x.bad === c.bad);
        if (g) g.reps.push(rep);
        else groups.push({ bad: c.bad, reps: [rep] });
      }
      fixes.push({
        id,
        title: worst.title,
        bad: groups.length === 1 ? worst.bad : worst.title,
        groups,
        tip: worst.tip,
        cue: worst.cue,
        severity: worst.severity,
        reps: failing.map((x) => x.rep),
      });
    }
  }
  fixes.sort((a, b) => WEIGHT[b.severity] * b.reps.length - WEIGHT[a.severity] * a.reps.length);

  const conc = reports.map((r) => r.concentric);
  const fastestEarly = Math.min(...conc.slice(0, 2));
  const slowdown = n >= 3 ? conc[n - 1] / fastestEarly - 1 : null;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  return {
    exercise,
    date: new Date().toISOString(),
    reps: n,
    fullReps: reports.filter((r) => r.full).length,
    halfReps: reports.filter((r) => !r.full).map((r) => r.index),
    avgScore: Math.round(avg(reports.map((r) => r.score))),
    strengths,
    fixes,
    slowdown,
    avgEccentric: avg(reports.map((r) => r.eccentric)),
    avgConcentric: avg(conc),
    repReports: reports,
  };
}

/** Plain-text version for copying into notes / a training log. */
export function summaryText(s: SetSummary, name: string): string {
  const lines = [
    `${name}: ${s.fullReps} full rep${s.fullReps === 1 ? '' : 's'}${s.halfReps.length ? ` + ${s.halfReps.length} half` : ''}, form score ${s.avgScore}/100`,
  ];
  if (s.strengths.length) lines.push('', 'Doing well:', ...s.strengths.map((x) => `  + ${x}`));
  if (s.fixes.length) {
    lines.push('', 'Work on:');
    for (const f of s.fixes) {
      const where = f.groups.map((g) => `${g.bad.toLowerCase()} on rep${g.reps.length > 1 ? 's' : ''} ${g.reps.join(', ')}`).join('; ');
      lines.push(`  - ${f.title}: ${where}. ${f.tip}`);
    }
  }
  if (s.slowdown !== null && s.slowdown > 0.4)
    lines.push('', `Last rep was ${(s.slowdown * 100).toFixed(0)}% slower than your first: you were close to failure.`);
  return lines.join('\n');
}
