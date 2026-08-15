import type { LearnerId, Sha256Hex } from './brand.js';
import type { UnsupportedDimension } from './twin.js';

/**
 * Fidelity is measured PREQUENTIALLY (§9): fit on attempts 1..k-1, predict attempt
 * k, compare to what the learner actually did. There is no cosmetic "twin accuracy"
 * scalar — every metric carries the count it was computed from, and sparse data
 * yields INSUFFICIENT_EVIDENCE, which gates (blocks) policy search.
 */
export type FidelityStatus = 'INSUFFICIENT_EVIDENCE' | 'FIT_ADEQUATE' | 'FIT_POOR';

export interface FidelityMetrics {
  /** Predicted-vs-actual answered questions scored. */
  readonly answeredPredicted: number;
  /** Mean Brier score of predicted correctness (lower better). Undefined if none. */
  readonly brier?: number;
  /** Expected calibration error over predicted-correctness bins. */
  readonly calibrationError?: number;
  /** Mean absolute error of predicted vs actual ln(activeMs). */
  readonly logTimeMae?: number;
  /** Fraction of held-out response times inside the twin's predictive interval. */
  readonly timeIntervalCoverage?: number;
  readonly timePredicted?: number;
  /** |predicted − actual| completion rate, averaged over folds. */
  readonly completionAbsError?: number;
  /** |predicted − actual| revisit rate, averaged over folds. */
  readonly revisitRateAbsError?: number;
}

export interface FidelityReport {
  readonly learnerId: LearnerId;
  readonly engineVersion: string;
  readonly attemptCount: number;
  /** Number of prequential predictions (held-out attempts) made. */
  readonly foldCount: number;
  readonly contextsCovered: readonly string[];
  readonly metrics: FidelityMetrics;
  readonly status: FidelityStatus;
  readonly reasonCodes: readonly string[];
  readonly unsupportedDimensions: readonly UnsupportedDimension[];
  readonly intervalMass: number;
  readonly fidelityDigest: Sha256Hex;
}
