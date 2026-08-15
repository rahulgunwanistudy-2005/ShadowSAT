import type { ContentManifest, Question, QuestionId } from '@shadowsat/contracts';
import { CONTENT_VERSION } from './version.js';
import { readingWritingQuestions } from './bank/reading-writing.js';
import { mathQuestions } from './bank/math.js';
import { buildManifest } from './manifest.js';
import { validateBank } from './validate.js';

export { CONTENT_VERSION } from './version.js';
export { buildManifest } from './manifest.js';
export { validateBank, type ContentProblem } from './validate.js';

/** The full original micro-bank. */
export const ALL_QUESTIONS: readonly Question[] = [...readingWritingQuestions, ...mathQuestions];

const byId = new Map<string, Question>(ALL_QUESTIONS.map((q) => [q.questionId as string, q]));

export function getQuestion(id: QuestionId): Question | undefined {
  return byId.get(id as string);
}

export function questionsByClass(questionClass: string): readonly Question[] {
  return ALL_QUESTIONS.filter((q) => q.questionClass === questionClass);
}

/** Distinct question classes present in the bank (sorted). */
export const QUESTION_CLASSES: readonly string[] = [
  ...new Set(ALL_QUESTIONS.map((q) => q.questionClass)),
].sort();

/** Content-addressed manifest of the loaded bank. */
export const CONTENT_MANIFEST: ContentManifest = buildManifest(ALL_QUESTIONS, CONTENT_VERSION);

/** Loads the bank, asserting structural validity. Throws on any content problem. */
export function loadValidatedBank(): { questions: readonly Question[]; manifest: ContentManifest } {
  const problems = validateBank(ALL_QUESTIONS);
  if (problems.length > 0) {
    const summary = problems.map((p) => `${p.questionId}: ${p.code} — ${p.message}`).join('\n');
    throw new Error(`Content bank is invalid:\n${summary}`);
  }
  return { questions: ALL_QUESTIONS, manifest: CONTENT_MANIFEST };
}
