import type {
  GradedOutcome,
  GridInQuestion,
  McqQuestion,
  Question,
  Sha256Hex,
  SubmittedAnswer,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';

/**
 * Content address of a question: the digest of its full immutable content
 * (including the answer key). This is the single source of a question's identity
 * used by the grader, the content manifest, and receipts.
 */
export function questionDigest(question: Question): Sha256Hex {
  return digest(question);
}

/** Normalize a free-text/grid-in string for non-numeric comparison. */
function normalizeString(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Parse a grid-in value as a number, supporting decimals and simple fractions. */
function parseNumeric(s: string): number | null {
  const t = s.trim().replace(/\s+/g, '');
  if (t === '') return null;
  const frac = /^([+-]?\d+)\/(\d+)$/.exec(t);
  if (frac) {
    const num = Number(frac[1]);
    const den = Number(frac[2]);
    if (den === 0) return null;
    return num / den;
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function gridInMatches(question: GridInQuestion, value: string): boolean {
  const tol = question.answerKey.numericTolerance ?? 0;
  const submittedNum = parseNumeric(value);
  const submittedNorm = normalizeString(value);
  for (const acceptable of question.answerKey.acceptable) {
    const acceptableNum = parseNumeric(acceptable);
    if (submittedNum !== null && acceptableNum !== null) {
      const eps = tol > 0 ? tol : 1e-9;
      if (Math.abs(submittedNum - acceptableNum) <= eps) return true;
    } else if (submittedNorm === normalizeString(acceptable)) {
      return true;
    }
  }
  return false;
}

function gradeMcq(question: McqQuestion, submitted: SubmittedAnswer): boolean {
  if (submitted.kind !== 'mcq') return false;
  return submitted.choiceId === question.answerKey.correctChoiceId;
}

/**
 * The trusted grader. Correctness is derived here from immutable content and the
 * submitted answer. Any `isCorrect` a client might have computed is irrelevant.
 */
export function gradeQuestion(question: Question, submitted: SubmittedAnswer): GradedOutcome {
  const isAnswered = submitted.kind !== 'unanswered';
  let isCorrect = false;
  if (isAnswered) {
    if (question.kind === 'mcq') {
      isCorrect = gradeMcq(question, submitted);
    } else {
      isCorrect = submitted.kind === 'grid-in' && gridInMatches(question, submitted.value);
    }
  }
  return {
    questionId: question.questionId,
    kind: question.kind,
    submitted,
    isAnswered,
    isCorrect,
    contentDigest: questionDigest(question),
  };
}
