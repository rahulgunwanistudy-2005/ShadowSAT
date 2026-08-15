import type { ModuleSlot, QuestionId } from '@shadowsat/contracts';
import { ALL_QUESTIONS, getQuestion } from '@shadowsat/content';
import { defineBlueprint, type QuestionResolver } from '@shadowsat/core';

export const resolver: QuestionResolver = { getQuestion: (id: QuestionId) => getQuestion(id) };

/** Baseline diagnostic module: a fixed spread of math + reading-writing items. */
const chosen = [
  ...ALL_QUESTIONS.filter((q) => q.section === 'math').slice(0, 5),
  ...ALL_QUESTIONS.filter((q) => q.section === 'reading-writing').slice(0, 3),
];

export const BASELINE_QUESTION_IDS: readonly QuestionId[] = chosen.map((q) => q.questionId);

const slots: ModuleSlot[] = chosen.map((q) => ({
  questionId: q.questionId,
  questionClass: q.questionClass,
  section: q.section,
  difficulty: q.difficulty,
  kind: q.kind,
  estimatedTimeMaxSec: q.estimatedTime.max,
  toolEligible: q.toolEligible,
}));

const totalTimeSec = Math.round(chosen.reduce((s, q) => s + q.estimatedTime.max, 0) * 1.4);

export const BASELINE_MODULE = defineBlueprint('baseline', slots, totalTimeSec);
export const BASELINE_TOTAL_SEC = totalTimeSec;
