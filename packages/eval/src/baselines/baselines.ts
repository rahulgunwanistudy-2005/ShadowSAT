import type { ModuleBlueprint, Policy, TwinSnapshot } from '@shadowsat/contracts';
import {
  NATURAL_POLICY,
  runSimulations,
  type SimConfig,
  DEFAULT_SIM_CONFIG,
} from '@shadowsat/core';

/**
 * TEST/EVALUATION ONLY baselines. Used in Phase 14 to test whether the robust
 * optimizer's complexity earns its keep vs simpler selection rules.
 */

/** Baseline: never change — always keep the natural policy. */
export function alwaysNatural(): Policy {
  return NATURAL_POLICY;
}

/**
 * Baseline: pick the candidate with the highest mean correct count, ignoring
 * robustness (variance / lower tail / complexity). A naive "highest mean" chooser.
 */
export function highestMeanPolicy(
  twin: TwinSnapshot,
  blueprint: ModuleBlueprint,
  candidates: readonly Policy[],
  request: { worlds: number; seedBase: string },
  simConfig: SimConfig = DEFAULT_SIM_CONFIG,
): Policy {
  let best: Policy = candidates[0] ?? NATURAL_POLICY;
  let bestMean = -Infinity;
  for (const policy of candidates) {
    const batch = runSimulations(twin, blueprint, policy, request, simConfig);
    const m = batch.results.reduce((s, r) => s + r.correct, 0) / batch.results.length;
    if (m > bestMean) {
      bestMean = m;
      best = policy;
    }
  }
  return best;
}
