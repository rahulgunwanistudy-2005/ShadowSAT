import type { QuestionId, Sha256Hex } from './brand.js';
import type { QuestionKind, SubmittedAnswer } from './content.js';

/**
 * Result of the TRUSTED grader. Correctness here is derived from immutable content
 * + the submitted answer — never accepted from the client. `answerDigest` binds the
 * outcome to the exact content the grader used.
 */
export interface GradedOutcome {
  readonly questionId: QuestionId;
  readonly kind: QuestionKind;
  readonly submitted: SubmittedAnswer;
  readonly isAnswered: boolean;
  readonly isCorrect: boolean;
  /** Digest of the immutable content used to grade (question content address). */
  readonly contentDigest: Sha256Hex;
}
