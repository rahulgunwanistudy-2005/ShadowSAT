import type { ModuleBlueprint, ObjectiveConfig, Policy } from '@shadowsat/contracts';
import {
  DEFAULT_OBJECTIVE,
  DEFAULT_SIM_CONFIG,
  Rng,
  simulateModule,
  type SimConfig,
} from '@shadowsat/core';
import { personaWorld, type TruthPersona } from '../truth/persona.js';

/**
 * TEST/EVALUATION ONLY. The oracle computes a policy's TRUE expected utility by
 * simulating with the persona's real (fixed) parameters — no fitted twin, no
 * epistemic uncertainty. Regret = trueUtility(oracle-best) − trueUtility(selected)
 * tells us whether the engine's fitted decision matches what was actually optimal.
 */
export interface OracleResult {
  readonly policyId: string;
  readonly trueUtility: number;
  readonly trueCorrectMean: number;
  readonly trueCompletionMean: number;
}

export interface OracleRequest {
  readonly worlds: number;
  readonly seedBase: string;
}

function mean(xs: readonly number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length;
}
function sd(xs: readonly number[], m: number): number {
  if (xs.length < 2) return 0;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

export function oracleEvaluate(
  persona: TruthPersona,
  blueprint: ModuleBlueprint,
  policy: Policy,
  request: OracleRequest,
  objective: ObjectiveConfig = DEFAULT_OBJECTIVE,
  simConfig: SimConfig = DEFAULT_SIM_CONFIG,
): OracleResult {
  const world = personaWorld(persona);
  const total = blueprint.slots.length;
  const correct: number[] = [];
  const unanswered: number[] = [];
  const answered: number[] = [];
  for (let i = 0; i < request.worlds; i++) {
    const rng = Rng.fromSeed(`${request.seedBase}/w/${i}`);
    const res = simulateModule(blueprint, policy, world, rng, simConfig);
    correct.push(res.correct);
    unanswered.push(res.unanswered);
    answered.push(res.answered);
  }
  const cMean = mean(correct);
  const cSd = sd(correct, cMean);
  const sorted = [...correct].sort((a, b) => a - b);
  const tail = Math.max(0, cMean - quantile(sorted, objective.tailQuantile));
  const utility =
    cMean -
    objective.lambdaUnanswered * mean(unanswered) -
    objective.lambdaSd * cSd -
    objective.lambdaTail * tail -
    objective.lambdaComplexity * policy.rules.length;
  return {
    policyId: policy.policyId,
    trueUtility: utility,
    trueCorrectMean: cMean,
    trueCompletionMean: total > 0 ? mean(answered) / total : 0,
  };
}

export function oracleRank(
  persona: TruthPersona,
  blueprint: ModuleBlueprint,
  policies: readonly Policy[],
  request: OracleRequest,
  objective: ObjectiveConfig = DEFAULT_OBJECTIVE,
  simConfig: SimConfig = DEFAULT_SIM_CONFIG,
): OracleResult[] {
  return policies
    .map((p) => oracleEvaluate(persona, blueprint, p, request, objective, simConfig))
    .sort((a, b) => b.trueUtility - a.trueUtility);
}

/** True-utility regret of `selectedPolicyId` vs the oracle-best among `policies`. */
export function policyRegret(
  persona: TruthPersona,
  blueprint: ModuleBlueprint,
  policies: readonly Policy[],
  selectedPolicyId: string,
  request: OracleRequest,
  objective: ObjectiveConfig = DEFAULT_OBJECTIVE,
  simConfig: SimConfig = DEFAULT_SIM_CONFIG,
): number {
  const ranked = oracleRank(persona, blueprint, policies, request, objective, simConfig);
  const best = ranked[0]!;
  const selected = ranked.find((r) => r.policyId === selectedPolicyId) ?? best;
  return best.trueUtility - selected.trueUtility;
}
