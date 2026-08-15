import type { AttemptId, LearnerId, QuestionId, ContentVersion, Sha256Hex } from './brand.js';
import type { Section, Difficulty } from './content.js';
import type { EvidenceClass } from './version.js';

/**
 * Deterministic per-question behavioral features. Derived purely from a sealed
 * attempt + immutable content — same inputs always yield the same feature digest.
 * "Missing" is represented by `undefined`, never by 0 (missing evidence ≠ zero).
 */
export interface QuestionFeature {
  readonly questionId: QuestionId;
  readonly questionClass: string;
  readonly section: Section;
  readonly difficulty: Difficulty;
  readonly position: number;
  /** Position within the module scaled to [0, 1]; 0 for single-question modules. */
  readonly normalizedPosition: number;
  /** True if the question was ever presented (engaged). */
  readonly engaged: boolean;
  readonly answered: boolean;
  readonly correct: boolean;
  readonly activeMs: number;
  /** ln(activeMs); undefined when not engaged or activeMs ≤ 0 (missing, not 0). */
  readonly logActiveMs?: number;
  /** Active time exceeded the content-adjusted stall threshold. Undefined if not engaged. */
  readonly stalled?: boolean;
  readonly flagged: boolean;
  readonly revisited: boolean;
  readonly answerChanged: boolean;
  readonly toolEligible: boolean;
  readonly toolUsed: boolean;
  /** Only present if the student explicitly recorded confidence. */
  readonly confidence?: number;
}

/** Attempt-level rollups plus the per-question feature rows. */
export interface AttemptFeatures {
  readonly attemptId: AttemptId;
  readonly learnerId: LearnerId;
  readonly contentVersion: ContentVersion;
  /** Content address of the sealed attempt these features were derived from. */
  readonly sealedDigest: Sha256Hex;
  /** Inherited from the sealed attempt; the twin refuses to mix classes. */
  readonly evidenceClass: EvidenceClass;
  readonly plannedCount: number;
  readonly engagedCount: number;
  readonly answeredCount: number;
  readonly unansweredCount: number;
  readonly correctCount: number;
  /** answeredCount / plannedCount. */
  readonly completionRate: number;
  readonly stallCount: number;
  readonly questionFeatures: readonly QuestionFeature[];
  /** Digest of the feature-extraction config used (provenance). */
  readonly featureConfigDigest: Sha256Hex;
  /** Content address of this feature set. */
  readonly featuresDigest: Sha256Hex;
}
