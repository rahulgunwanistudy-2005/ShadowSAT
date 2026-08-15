import type {
  ModuleBlueprint,
  ObjectiveConfig,
  Policy,
  PolicyDecision,
  PolicyDistribution,
  SimResult,
  TwinSnapshot,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { Rng } from '../rng/rng.js';
import { simulateModule } from '../simulation/simulate.js';
import { sampleWorld, type World } from '../simulation/world.js';
import { DEFAULT_SIM_CONFIG, type SimConfig } from '../simulation/config.js';

export const DEFAULT_OBJECTIVE: ObjectiveConfig = {
  lambdaUnanswered: 0.5,
  lambdaSd: 0.25,
  lambdaTail: 0.25,
  lambdaComplexity: 0.1,
  tailQuantile: 0.1,
  minUtilityDelta: 0.25,
  minSwitchProbability: 0.6,
};

export interface OptimizeRequest {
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

/** Value at quantile q (0..1) of a sample via linear interpolation on the sorted data. */
function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

function distributionFor(
  policy: Policy,
  results: readonly SimResult[],
  worlds: number,
  obj: ObjectiveConfig,
): PolicyDistribution {
  const correct = results.map((r) => r.correct);
  const sortedCorrect = [...correct].sort((a, b) => a - b);
  const correctMean = mean(correct);
  const correctSd = sd(correct, correctMean);
  const correctLowerTail = quantile(sortedCorrect, obj.tailQuantile);
  const unansweredMean = mean(results.map((r) => r.unanswered));
  const total = results[0] ? results[0].answered + results[0].unanswered : 0;
  const completionMean = total > 0 ? mean(results.map((r) => r.answered / total)) : 0;
  const timeReserveMeanSec = mean(results.map((r) => r.timeReserveSec));
  const complexity = policy.rules.length;
  // Tail penalty: dispersion of the lower tail from the mean (robustness cost).
  const tailPenalty = Math.max(0, correctMean - correctLowerTail);
  const utility =
    correctMean -
    obj.lambdaUnanswered * unansweredMean -
    obj.lambdaSd * correctSd -
    obj.lambdaTail * tailPenalty -
    obj.lambdaComplexity * complexity;

  return {
    policyId: policy.policyId,
    policyName: policy.name,
    worlds,
    correctMean,
    correctSd,
    correctLowerTail,
    correctInterval: {
      lo: quantile(sortedCorrect, (1 - 0.9) / 2),
      hi: quantile(sortedCorrect, 1 - (1 - 0.9) / 2),
      mass: 0.9,
    },
    unansweredMean,
    completionMean,
    timeReserveMeanSec,
    complexity,
    utility,
  };
}

/** Paired P(candidate beats current on correct count) across identical worlds. */
function pairedWinProbability(
  candidate: readonly SimResult[],
  current: readonly SimResult[],
): number {
  const n = Math.min(candidate.length, current.length);
  if (n === 0) return 0;
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const c = candidate[i]!.correct;
    const b = current[i]!.correct;
    if (c > b) wins += 1;
    else if (c === b) wins += 0.5;
  }
  return wins / n;
}

/**
 * Robust policy optimization (§12). Evaluates every candidate over the SAME seeded
 * posterior worlds (paired comparison), scores a transparent robust utility, and
 * switches only if BOTH the minimum utility delta and the minimum paired switch
 * probability are met. A promising-but-uncertain candidate yields
 * COLLECT_MORE_EVIDENCE rather than a premature switch.
 */
export function optimizePolicy(
  twin: TwinSnapshot,
  blueprint: ModuleBlueprint,
  candidates: readonly Policy[],
  currentPolicy: Policy,
  request: OptimizeRequest,
  objective: ObjectiveConfig = DEFAULT_OBJECTIVE,
  simConfig: SimConfig = DEFAULT_SIM_CONFIG,
): PolicyDecision {
  const pool = candidates.some((c) => c.policyId === currentPolicy.policyId)
    ? [...candidates]
    : [currentPolicy, ...candidates];

  // Pre-sample each posterior world ONCE and reuse it across every candidate.
  // World sampling depends only on the seed (not the policy), so this is
  // byte-identical to evaluating each policy with its own runSimulations call —
  // just without redundantly re-drawing the (expensive) worlds per candidate.
  const worlds: World[] = new Array(request.worlds);
  const worldRngs: Rng[] = new Array(request.worlds);
  const seeds: string[] = new Array(request.worlds);
  for (let i = 0; i < request.worlds; i++) {
    const seed = `${request.seedBase}/w/${i}`;
    const worldRng = Rng.fromSeed(seed);
    seeds[i] = seed;
    worldRngs[i] = worldRng;
    worlds[i] = sampleWorld(twin, worldRng);
  }

  const resultsByPolicy = new Map<string, SimResult[]>();
  const dists: PolicyDistribution[] = [];
  for (const policy of pool) {
    const results: SimResult[] = new Array(request.worlds);
    for (let i = 0; i < request.worlds; i++) {
      // Identical to runSimulations: the sim stream is worldRng.fork('sim'); fork
      // re-derives from the stream id, so re-forking per policy is deterministic.
      const simRng = worldRngs[i]!.fork('sim');
      results[i] = {
        ...simulateModule(blueprint, policy, worlds[i]!, simRng, simConfig),
        seed: seeds[i]!,
      };
    }
    resultsByPolicy.set(policy.policyId, results);
    dists.push(distributionFor(policy, results, request.worlds, objective));
  }

  // Deterministic ranking: utility desc, tie-broken by lower complexity then policyId.
  const rankings = [...dists].sort(
    (a, b) =>
      b.utility - a.utility || a.complexity - b.complexity || (a.policyId < b.policyId ? -1 : 1),
  );

  const current = dists.find((d) => d.policyId === currentPolicy.policyId)!;
  const best = rankings[0]!;

  const reasonCodes: string[] = [];
  let action: PolicyDecision['action'];
  let selectedPolicyId: string;
  let switchProbability = 0;
  let expectedUtilityDelta = 0;

  if (best.policyId === currentPolicy.policyId) {
    action = 'KEEP_POLICY';
    selectedPolicyId = currentPolicy.policyId;
    reasonCodes.push('current policy already maximizes the robust utility');
  } else {
    expectedUtilityDelta = best.utility - current.utility;
    switchProbability = pairedWinProbability(
      resultsByPolicy.get(best.policyId)!,
      resultsByPolicy.get(currentPolicy.policyId)!,
    );
    const deltaOk = expectedUtilityDelta >= objective.minUtilityDelta;
    const probOk = switchProbability >= objective.minSwitchProbability;
    if (deltaOk && probOk) {
      action = 'SWITCH_POLICY';
      selectedPolicyId = best.policyId;
      reasonCodes.push(
        `utility delta ${expectedUtilityDelta.toFixed(3)} ≥ ${objective.minUtilityDelta} and switch probability ${switchProbability.toFixed(2)} ≥ ${objective.minSwitchProbability}`,
      );
    } else if (deltaOk) {
      action = 'COLLECT_MORE_EVIDENCE';
      selectedPolicyId = currentPolicy.policyId;
      reasonCodes.push(
        `candidate looks better (Δutility ${expectedUtilityDelta.toFixed(3)}) but switch probability ${switchProbability.toFixed(2)} < ${objective.minSwitchProbability}: gather more evidence`,
      );
    } else {
      action = 'KEEP_POLICY';
      selectedPolicyId = currentPolicy.policyId;
      reasonCodes.push(
        `best candidate gain ${expectedUtilityDelta.toFixed(3)} < ${objective.minUtilityDelta}: keep current`,
      );
    }
  }

  const runnerUp = rankings.find((r) => r.policyId !== selectedPolicyId)?.policyId;

  const withoutDigest = {
    action,
    currentPolicyId: currentPolicy.policyId,
    selectedPolicyId,
    ...(runnerUp !== undefined ? { runnerUpPolicyId: runnerUp } : {}),
    rankings,
    switchProbability,
    expectedUtilityDelta,
    objective,
    worlds: request.worlds,
    seedBase: request.seedBase,
    reasonCodes,
  } satisfies Omit<PolicyDecision, 'decisionDigest'>;

  return { ...withoutDigest, decisionDigest: digest(withoutDigest) };
}
