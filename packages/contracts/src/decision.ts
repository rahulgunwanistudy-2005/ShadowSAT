import type { Sha256Hex } from './brand.js';
import type { Interval } from './twin.js';

/**
 * Objective weights for the robust utility (§12). These are documented,
 * configurable engineering choices — NOT scientific truth — and are
 * content-addressed into the decision receipt. Sensitivity is tested in Phase 14.
 *
 *   U = E(correct) − λu·E(unanswered) − λsd·SD(correct) − λtail·TailPenalty − λc·Complexity
 */
export interface ObjectiveConfig {
  readonly lambdaUnanswered: number;
  readonly lambdaSd: number;
  readonly lambdaTail: number;
  readonly lambdaComplexity: number;
  /** Lower-tail quantile for the tail penalty (e.g. 0.1 → 10th percentile). */
  readonly tailQuantile: number;
  /** A switch requires the utility gain to be at least this. */
  readonly minUtilityDelta: number;
  /** ...AND the paired posterior P(candidate beats current) to be at least this. */
  readonly minSwitchProbability: number;
}

/** Modeled outcome distribution for one policy across the simulated worlds. */
export interface PolicyDistribution {
  readonly policyId: string;
  readonly policyName: string;
  readonly worlds: number;
  readonly correctMean: number;
  readonly correctSd: number;
  readonly correctLowerTail: number;
  readonly correctInterval: Interval;
  readonly unansweredMean: number;
  readonly completionMean: number;
  readonly timeReserveMeanSec: number;
  readonly complexity: number;
  readonly utility: number;
}

export type DecisionAction = 'KEEP_POLICY' | 'SWITCH_POLICY' | 'COLLECT_MORE_EVIDENCE';

export interface PolicyDecision {
  readonly action: DecisionAction;
  readonly currentPolicyId: string;
  readonly selectedPolicyId: string;
  readonly runnerUpPolicyId?: string;
  /** All candidates ranked by utility (descending). */
  readonly rankings: readonly PolicyDistribution[];
  /** Paired P(selected outperforms current on correct count) across worlds. */
  readonly switchProbability: number;
  readonly expectedUtilityDelta: number;
  readonly objective: ObjectiveConfig;
  readonly worlds: number;
  readonly seedBase: string;
  readonly reasonCodes: readonly string[];
  readonly decisionDigest: Sha256Hex;
}
