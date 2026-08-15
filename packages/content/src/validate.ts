import { CHOICE_IDS, type Question } from '@shadowsat/contracts';

export interface ContentProblem {
  readonly questionId: string;
  readonly code: string;
  readonly message: string;
}

/**
 * Structural validation of the content bank. Garbage item metadata corrupts the
 * twin, so this is a first-class backend check, not cosmetic. Returns every problem
 * found (empty array === valid).
 */
export function validateBank(questions: readonly Question[]): ContentProblem[] {
  const problems: ContentProblem[] = [];
  const seen = new Set<string>();

  for (const q of questions) {
    const id = q.questionId as string;
    const push = (code: string, message: string): void => {
      problems.push({ questionId: id, code, message });
    };

    if (seen.has(id)) push('duplicate-id', `Duplicate questionId "${id}"`);
    seen.add(id);

    if (q.prompt.trim() === '') push('empty-prompt', 'Prompt is empty');
    if (q.difficulty < 1 || q.difficulty > 5) push('bad-difficulty', `Difficulty out of range`);
    if (!(q.estimatedTime.min > 0 && q.estimatedTime.min <= q.estimatedTime.max)) {
      push('bad-time-band', `estimatedTime must satisfy 0 < min <= max`);
    }
    if (q.questionClass.trim() === '') push('empty-class', 'questionClass is empty');
    if (q.representationTags.some((t) => t.trim() === '')) {
      push('empty-tag', 'representationTags contains an empty tag');
    }

    if (q.kind === 'mcq') {
      const ids = q.choices.map((c) => c.id);
      if (q.choices.length < 2 || q.choices.length > 4) {
        push('bad-choice-count', `MCQ must have 2–4 choices, got ${q.choices.length}`);
      }
      if (new Set(ids).size !== ids.length) push('dup-choice-id', 'Duplicate choice ids');
      for (const c of q.choices) {
        if (!CHOICE_IDS.includes(c.id)) push('bad-choice-id', `Invalid choice id "${c.id}"`);
        if (c.text.trim() === '') push('empty-choice', `Choice ${c.id} has empty text`);
      }
      if (!ids.includes(q.answerKey.correctChoiceId)) {
        push('answer-not-in-choices', `correctChoiceId "${q.answerKey.correctChoiceId}" absent`);
      }
    } else {
      if (q.answerKey.acceptable.length === 0)
        push('no-acceptable', 'grid-in has no acceptable answers');
      if (q.answerKey.acceptable.some((a) => a.trim() === '')) {
        push('empty-acceptable', 'grid-in acceptable answer is empty');
      }
      if ((q.answerKey.numericTolerance ?? 0) < 0) push('bad-tolerance', 'numericTolerance < 0');
    }
  }
  return problems;
}
