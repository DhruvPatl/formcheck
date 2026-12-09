import { bench } from './bench';
import { rdl } from './rdl';
import { squat } from './squat';
import type { Analyzer, ExerciseId } from './types';

export const ANALYZERS: Record<ExerciseId, Analyzer> = { squat, bench, rdl };
export type { Analyzer, ExerciseId } from './types';
