import type { LearnerId, Sha256Hex } from './brand.js';
import type { Interval } from './twin.js';

export type VerificationVerdict =
  'RETAIN_POLICY' | 'REVISE_POLICY' | 'REVOKE_POLICY' | 'COLLECT_MORE_EVIDENCE';

/** An observed before→after change on a real behavioral metric (never causal). */
export interface ObservedChange {
  readonly metric: string;
  readonly before: number;
  readonly after: number;
  readonly delta: number;
}

/**
 * VERIFICATION RECEIPT (§14). Compares the deployed policy's pre-retest modeled
 * expectation with the learner's ACTUAL next attempt, and reports observed changes
 * in per-learner behavior. Wording is observational: consistent-with, not caused-by.
 */
export interface VerificationReceipt {
  readonly learnerId: LearnerId;
  readonly engineVersion: string;
  readonly priorReceiptDigest: Sha256Hex;
  readonly deployedPolicyId: string;
  /** Whether the retest was actually taken under the deployed policy. */
  readonly deployedAsExpected: boolean;
  readonly retestSealedDigest: Sha256Hex;

  readonly predictedCorrectMean?: number;
  readonly predictedCorrectInterval?: Interval;
  readonly predictedCompletionMean?: number;

  readonly observedCorrect: number;
  readonly observedAnswered: number;
  readonly observedUnanswered: number;
  readonly observedCompletion: number;
  readonly observedMedianActiveMs: number;
  readonly observedStallRate: number;
  readonly observedRevisitRate: number;

  readonly changes: readonly ObservedChange[];
  readonly withinPrediction: boolean;

  readonly verdict: VerificationVerdict;
  readonly reasonCodes: readonly string[];
  readonly refittedTwinDigest: Sha256Hex;
  readonly verificationDigest: Sha256Hex;
}
