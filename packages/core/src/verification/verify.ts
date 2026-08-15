import {
  ENGINE_VERSION,
  type AttemptFeatures,
  type DecisionReceipt,
  type LearnerId,
  type ObservedChange,
  type QuestionFeature,
  type SealedAttempt,
  type VerificationReceipt,
  type VerificationVerdict,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { extractAttemptFeatures } from '../features/extract.js';
import { DEFAULT_FEATURE_CONFIG, type FeatureConfig } from '../features/config.js';
import { fitTwin } from '../twin/fit.js';
import { DEFAULT_TWIN_CONFIG, type TwinConfig } from '../twin/config.js';
import { NATURAL_POLICY } from '../policy/policy.js';
import type { QuestionResolver } from '../telemetry/reconstruct.js';

export interface VerifyRetestInput {
  readonly learnerId: LearnerId;
  readonly priorReceipt: DecisionReceipt;
  /** Feature sets the prior receipt was built from (chronological, pre-retest). */
  readonly priorFeatures: readonly AttemptFeatures[];
  /** The new attempt, taken under the deployed policy. */
  readonly retestSealed: SealedAttempt;
  readonly resolver: QuestionResolver;
  readonly featureConfig?: FeatureConfig;
  readonly twinConfig?: TwinConfig;
  /** Tolerance for "not worse" comparisons on rates. */
  readonly epsilon?: number;
}

function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!;
}
function mean(xs: readonly number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}
function rate(items: readonly QuestionFeature[], pred: (f: QuestionFeature) => boolean): number {
  const engaged = items.filter((f) => f.engaged);
  return engaged.length === 0 ? 0 : engaged.filter(pred).length / engaged.length;
}

/**
 * Verify a policy against the learner's real retest (§14). Compares the deployed
 * policy's pre-retest modeled expectation and the pre-retest behavior with the
 * actual retest, then returns RETAIN / REVISE / REVOKE / COLLECT_MORE_EVIDENCE.
 * All claims are observational.
 */
export function verifyRetest(input: VerifyRetestInput): VerificationReceipt {
  const featureConfig = input.featureConfig ?? DEFAULT_FEATURE_CONFIG;
  const twinConfig = input.twinConfig ?? DEFAULT_TWIN_CONFIG;
  const eps = input.epsilon ?? 0.01;

  const retest = extractAttemptFeatures(input.retestSealed, input.resolver, featureConfig);
  const retestEngaged = retest.questionFeatures.filter((f) => f.engaged);

  // Predicted distribution for the deployed policy from the prior receipt.
  const predicted = input.priorReceipt.rankings.find(
    (r) => r.policyId === input.priorReceipt.selectedPolicyId,
  );

  // Pre-retest (before) aggregates.
  const priorAll: QuestionFeature[] = input.priorFeatures.flatMap((a) => [...a.questionFeatures]);
  const beforeCorrect = mean(input.priorFeatures.map((a) => a.correctCount));
  const beforeUnanswered = mean(input.priorFeatures.map((a) => a.unansweredCount));
  const beforeCompletion = mean(input.priorFeatures.map((a) => a.completionRate));
  const beforeMedianActive = median(
    priorAll.filter((f) => f.engaged && f.logActiveMs !== undefined).map((f) => f.activeMs),
  );
  const beforeStallRate = rate(priorAll, (f) => f.stalled === true);
  const beforeRevisitRate = rate(priorAll, (f) => f.revisited);

  // Observed (after) retest.
  const observedCorrect = retest.correctCount;
  const observedAnswered = retest.answeredCount;
  const observedUnanswered = retest.unansweredCount;
  const observedCompletion = retest.completionRate;
  const observedMedianActive = median(
    retestEngaged.filter((f) => f.logActiveMs !== undefined).map((f) => f.activeMs),
  );
  const observedStallRate = rate(retest.questionFeatures, (f) => f.stalled === true);
  const observedRevisitRate = rate(retest.questionFeatures, (f) => f.revisited);

  const changes: ObservedChange[] = [
    {
      metric: 'correct',
      before: beforeCorrect,
      after: observedCorrect,
      delta: observedCorrect - beforeCorrect,
    },
    {
      metric: 'unanswered',
      before: beforeUnanswered,
      after: observedUnanswered,
      delta: observedUnanswered - beforeUnanswered,
    },
    {
      metric: 'completionRate',
      before: beforeCompletion,
      after: observedCompletion,
      delta: observedCompletion - beforeCompletion,
    },
    {
      metric: 'medianActiveMs',
      before: beforeMedianActive,
      after: observedMedianActive,
      delta: observedMedianActive - beforeMedianActive,
    },
    {
      metric: 'stallRate',
      before: beforeStallRate,
      after: observedStallRate,
      delta: observedStallRate - beforeStallRate,
    },
    {
      metric: 'revisitRate',
      before: beforeRevisitRate,
      after: observedRevisitRate,
      delta: observedRevisitRate - beforeRevisitRate,
    },
  ];

  const deployedAsExpected =
    input.retestSealed.deployedPolicyId === input.priorReceipt.selectedPolicyId ||
    (input.retestSealed.deployedPolicyId === undefined &&
      input.priorReceipt.selectedPolicyId === NATURAL_POLICY.policyId);

  const withinPrediction =
    predicted !== undefined &&
    observedCorrect >= predicted.correctInterval.lo &&
    observedCorrect <= predicted.correctInterval.hi;

  const reasonCodes: string[] = [];
  let verdict: VerificationVerdict;

  if (!input.priorReceipt.gateAllowed || predicted === undefined) {
    verdict = 'COLLECT_MORE_EVIDENCE';
    reasonCodes.push('no gated policy prediction to verify against; keep collecting evidence');
  } else {
    const completionNotWorse = observedCompletion >= beforeCompletion - eps;
    const aboveLowerTail = observedCorrect >= predicted.correctInterval.lo;
    if (!deployedAsExpected) reasonCodes.push('retest was not taken under the deployed policy');

    if (aboveLowerTail && completionNotWorse) {
      verdict = 'RETAIN_POLICY';
      reasonCodes.push(
        `observed behavior consistent with the modeled benefit: completion ${(beforeCompletion * 100).toFixed(0)}%→${(observedCompletion * 100).toFixed(0)}%, correct ${beforeCorrect.toFixed(1)}→${observedCorrect}`,
      );
    } else if (!aboveLowerTail && observedCompletion < beforeCompletion - eps) {
      verdict = 'REVOKE_POLICY';
      reasonCodes.push(
        `observed correctness ${observedCorrect} below the modeled lower tail ${predicted.correctInterval.lo.toFixed(1)} and completion fell: revoke`,
      );
    } else {
      verdict = 'REVISE_POLICY';
      reasonCodes.push('mixed outcome vs prediction: revise the policy on the next cycle');
    }
  }

  const refittedTwin = fitTwin(input.learnerId, [...input.priorFeatures, retest], twinConfig);

  const withoutDigest = {
    learnerId: input.learnerId,
    engineVersion: ENGINE_VERSION,
    priorReceiptDigest: input.priorReceipt.receiptDigest,
    deployedPolicyId: input.priorReceipt.selectedPolicyId,
    deployedAsExpected,
    retestSealedDigest: input.retestSealed.sealedDigest,
    ...(predicted
      ? {
          predictedCorrectMean: predicted.correctMean,
          predictedCorrectInterval: predicted.correctInterval,
          predictedCompletionMean: predicted.completionMean,
        }
      : {}),
    observedCorrect,
    observedAnswered,
    observedUnanswered,
    observedCompletion,
    observedMedianActiveMs: observedMedianActive,
    observedStallRate,
    observedRevisitRate,
    changes,
    withinPrediction,
    verdict,
    reasonCodes,
    refittedTwinDigest: refittedTwin.twinDigest,
  } satisfies Omit<VerificationReceipt, 'verificationDigest'>;

  return { ...withoutDigest, verificationDigest: digest(withoutDigest) };
}
