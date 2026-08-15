import type {
  AttemptId,
  LearnerId,
  QuestionId,
  SessionId,
  ContentVersion,
  Sha256Hex,
} from './brand.js';
import type { GradedOutcome } from './grading.js';
import type { AttemptEndReason } from './events.js';
import type { EvidenceClass } from './version.js';

/**
 * Deterministic reconstruction of a single question's interaction within an
 * attempt. All timing is derived from monotonic event times only.
 */
export interface QuestionRecord {
  readonly questionId: QuestionId;
  readonly questionClass: string;
  readonly position: number;
  /** Number of distinct visits (presentations) to this question. */
  readonly visits: number;
  readonly firstPresentedMonotonicMs: number;
  readonly lastPresentedMonotonicMs: number;
  /** Total time the question was on-screen, summed across visits (monotonic ms). */
  readonly activeMs: number;
  /** Count of answer selections (initial) + changes. */
  readonly answerSelections: number;
  readonly answerChanges: number;
  readonly flaggedAtEnd: boolean;
  readonly flagToggles: number;
  readonly toolInvocations: number;
  /** Present only if the student explicitly recorded confidence. */
  readonly confidence?: number;
  /** Committed answer used for grading (absent → unanswered). */
  readonly outcome: GradedOutcome;
}

/**
 * An immutable, content-addressed snapshot of a graded attempt. This is the trusted
 * unit of evidence the twin/fidelity/simulation layers consume. Correctness lives
 * only in `outcome` (grader-derived), never taken from the client.
 */
export interface SealedAttempt {
  readonly attemptId: AttemptId;
  readonly sessionId: SessionId;
  readonly learnerId: LearnerId;
  readonly moduleId: string;
  readonly contentVersion: ContentVersion;
  readonly schemaVersion: number;
  readonly engineVersion: string;
  readonly startedMonotonicMs: number;
  readonly endedMonotonicMs: number;
  readonly endReason: AttemptEndReason;
  /** Deployed policy under which this attempt was taken (retest attempts). */
  readonly deployedPolicyId?: string;
  readonly questions: readonly QuestionRecord[];
  readonly eventCount: number;
  /** Digest of the ordered raw event ledger this attempt was reconstructed from. */
  readonly eventsDigest: Sha256Hex;
  readonly evidenceClass: EvidenceClass;
  /** Content address of this sealed attempt (computed over all fields except itself). */
  readonly sealedDigest: Sha256Hex;
}
