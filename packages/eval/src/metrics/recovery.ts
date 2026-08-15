import type { TwinSnapshot } from '@shadowsat/contracts';
import { personaParams, type TruthPersona } from '../truth/persona.js';

export interface ClassRecovery {
  readonly questionClass: string;
  readonly fitted: number;
  readonly truth: number;
  readonly absError: number;
}

export interface RecoveryReport {
  /** Mean absolute error of fitted P(correct) vs the persona's true rate. */
  readonly correctnessMae: number;
  readonly perClass: readonly ClassRecovery[];
}

/**
 * Estimator recovery: how close the fitted twin's per-class predictive correctness
 * is to the persona's TRUE generating probability. Under known truth this measures
 * whether the estimator actually recovers the parameter (should shrink with data).
 */
export function correctnessRecovery(twin: TwinSnapshot, persona: TruthPersona): RecoveryReport {
  const perClass: ClassRecovery[] = twin.correctnessByClass.map((c) => {
    const truth = personaParams(persona, c.questionClass).pCorrect;
    return {
      questionClass: c.questionClass,
      fitted: c.posterior.mean,
      truth,
      absError: Math.abs(c.posterior.mean - truth),
    };
  });
  const correctnessMae =
    perClass.length === 0 ? 0 : perClass.reduce((s, c) => s + c.absError, 0) / perClass.length;
  return { correctnessMae, perClass };
}
