import type { LearnerId, Sha256Hex } from './brand.js';
import type { EvidenceClass } from './version.js';

/**
 * COLD-START LADDER (§8). Personalization is gated by measured evidence, never
 * faked from defaults. A new learner starts at NO_EVIDENCE and climbs as real
 * observations accumulate.
 */
export type EvidenceLevel = 'NO_EVIDENCE' | 'INSUFFICIENT' | 'EXPLORATORY' | 'MODERATE' | 'HIGH';

export interface Interval {
  readonly lo: number;
  readonly hi: number;
  /** Central mass captured, e.g. 0.9 for a 90% interval. */
  readonly mass: number;
}

export interface BetaPosterior {
  readonly alpha: number;
  readonly beta: number;
  readonly mean: number;
  readonly interval: Interval;
}

/** Predictive correctness for a question class (NOT "true mastery"). */
export interface CorrectnessEstimate {
  readonly questionClass: string;
  /** Answered observations in this class. */
  readonly answered: number;
  readonly correct: number;
  /** Shrunk toward the learner's global rate; posterior is predictive. */
  readonly posterior: BetaPosterior;
}

/** Log-normal response-time estimate with hierarchical fallback provenance. */
export interface TimeEstimate {
  readonly key: string;
  readonly n: number;
  /** Mean of ln(activeMs). */
  readonly logMean: number;
  /** SD of ln(activeMs) (floored). */
  readonly logSd: number;
  /** Predicted median active time (ms) = exp(logMean). */
  readonly medianMs: number;
  readonly medianIntervalMs: Interval;
  /** How the estimate was pooled: 'class' | 'section' | 'global' fallback source. */
  readonly source: 'class' | 'section' | 'global';
}

/** An observational association (never labeled causal). */
export interface AssociationEstimate {
  readonly withCondition: BetaPosterior;
  readonly withoutCondition: BetaPosterior;
  /** withCondition.mean − withoutCondition.mean (predictive, observational). */
  readonly deltaMean: number;
  readonly nWith: number;
  readonly nWithout: number;
}

export interface ConfidenceCalibration {
  readonly n: number;
  /** Mean squared error of (confidence − outcome). Lower is better-calibrated. */
  readonly brier: number;
}

export interface UnsupportedDimension {
  readonly dimension: string;
  readonly reason: string;
}

/** Evidence counts per dimension, so a reviewer sees exactly what backs each estimate. */
export interface DimensionEvidence {
  readonly correctness: number;
  readonly responseTime: number;
  readonly stall: number;
  readonly review: number;
  readonly answerChange: number;
  readonly toolUse: number;
  readonly lateModule: number;
  readonly confidence: number;
}

/**
 * A versioned, content-addressed snapshot of the learner's behavioral twin, fit
 * ONLY from that learner's real sealed attempts. Every estimate carries its
 * evidence count and uncertainty; unsupported dimensions are declared, not faked.
 */
export interface TwinSnapshot {
  readonly learnerId: LearnerId;
  readonly engineVersion: string;
  readonly evidenceClass: EvidenceClass;
  readonly attemptCount: number;
  readonly totalEngaged: number;
  readonly totalAnswered: number;
  readonly totalCorrect: number;
  readonly evidenceLevel: EvidenceLevel;

  readonly globalCorrectness: BetaPosterior;
  readonly correctnessByClass: readonly CorrectnessEstimate[];

  readonly globalResponseTime: TimeEstimate;
  readonly responseTimeByClass: readonly TimeEstimate[];

  readonly globalStall: BetaPosterior;
  readonly flagRate: BetaPosterior;
  readonly revisitRate: BetaPosterior;

  readonly answerChangeAssociation?: AssociationEstimate;
  readonly toolUseAssociation?: AssociationEstimate;
  readonly lateModuleCorrectnessDrift?: AssociationEstimate;
  readonly confidenceCalibration?: ConfidenceCalibration;

  readonly supportedDimensions: readonly string[];
  readonly unsupportedDimensions: readonly UnsupportedDimension[];
  readonly dimensionEvidence: DimensionEvidence;

  /** Sealed attempt digests this twin was fit from (provenance). */
  readonly sourceSealedDigests: readonly Sha256Hex[];
  readonly twinDigest: Sha256Hex;
}
