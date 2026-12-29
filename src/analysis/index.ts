import { bench } from './bench';
import { dip } from './dip';
import { pullup } from './pullup';
import { pushup } from './pushup';
import { rdl } from './rdl';
import { squat } from './squat';
import type { Analyzer, ExerciseId } from './types';

export const ANALYZERS: Record<ExerciseId, Analyzer> = { squat, bench, rdl, pushup, pullup, dip };
export type { Analyzer, ExerciseId } from './types';
