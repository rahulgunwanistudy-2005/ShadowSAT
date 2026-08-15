import {
  asLearnerId,
  type ContentVersion,
  type ModuleBlueprint,
  type ObjectiveConfig,
  type Policy,
  type PolicyDecision,
  type Question,
  type TwinSnapshot,
} from '@shadowsat/contracts';
import {
  DEFAULT_OBJECTIVE,
  DEFAULT_TWIN_CONFIG,
  extractAttemptFeatures,
  fitTwin,
  generateCandidates,
  NATURAL_POLICY,
  optimizePolicy,
  type QuestionResolver,
  type TwinConfig,
} from '@shadowsat/core';
import { synthesizeHistory } from './truth/synthesize.js';
import type { TruthPersona } from './truth/persona.js';

/** Fit a twin from a persona's synthetic history (evaluation convenience). */
export function fitTwinFrom(
  persona: TruthPersona,
  questions: readonly Question[],
  resolver: QuestionResolver,
  contentVersion: ContentVersion,
  attempts: number,
  seedBase: string,
  twinConfig: TwinConfig = DEFAULT_TWIN_CONFIG,
): TwinSnapshot {
  const history = synthesizeHistory(
    persona,
    questions,
    seedBase,
    resolver,
    contentVersion,
    attempts,
  );
  const features = history.map((s) => extractAttemptFeatures(s, resolver));
  return fitTwin(asLearnerId(`persona:${persona.personaId}`), features, twinConfig);
}

export interface DecideResult {
  readonly twin: TwinSnapshot;
  readonly candidates: readonly Policy[];
  readonly decision: PolicyDecision;
}

/** Fit → generate candidates → optimize, with overridable twin/objective configs. */
export function fitAndDecide(
  persona: TruthPersona,
  questions: readonly Question[],
  blueprint: ModuleBlueprint,
  resolver: QuestionResolver,
  contentVersion: ContentVersion,
  opts: {
    attempts: number;
    worlds: number;
    seedBase: string;
    twinConfig?: TwinConfig;
    objective?: ObjectiveConfig;
  },
): DecideResult {
  const twin = fitTwinFrom(
    persona,
    questions,
    resolver,
    contentVersion,
    opts.attempts,
    opts.seedBase,
    opts.twinConfig ?? DEFAULT_TWIN_CONFIG,
  );
  const candidates = generateCandidates(twin, blueprint);
  const decision = optimizePolicy(
    twin,
    blueprint,
    candidates,
    NATURAL_POLICY,
    { worlds: opts.worlds, seedBase: opts.seedBase },
    opts.objective ?? DEFAULT_OBJECTIVE,
  );
  return { twin, candidates, decision };
}
