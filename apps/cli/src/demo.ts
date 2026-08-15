import {
  asAttemptId,
  asLearnerId,
  asSessionId,
  type ModuleSlot,
  type ProvidedAnswer,
  type Question,
  type ShadowEvent,
} from '@shadowsat/contracts';
import { ALL_QUESTIONS, CONTENT_VERSION } from '@shadowsat/content';
import { LedgerBuilder } from '@shadowsat/core';
import type { AttemptBundle } from './bundle.js';

/**
 * Generate a demo bundle from the REAL content bank using the LedgerBuilder — these
 * are legitimate real-shaped reconstruction fixtures, not synthetic personas. It
 * models a consistent learner (strong on math, weak on reading-writing) so the
 * engine has enough evidence to reach a decision. The true acceptance path is the
 * web attempt runner; this exists so the loop is runnable from the CLI today.
 */
function answerFor(q: Question, wantCorrect: boolean): ProvidedAnswer {
  if (q.kind === 'mcq') {
    if (wantCorrect) return { kind: 'mcq', choiceId: q.answerKey.correctChoiceId };
    const wrong = q.choices.find((c) => c.id !== q.answerKey.correctChoiceId)!;
    return { kind: 'mcq', choiceId: wrong.id };
  }
  return { kind: 'grid-in', value: wantCorrect ? q.answerKey.acceptable[0]! : '-999999' };
}

export function makeDemoBundle(attempts = 5): AttemptBundle {
  const chosen = [
    ...ALL_QUESTIONS.filter((q) => q.section === 'math').slice(0, 5),
    ...ALL_QUESTIONS.filter((q) => q.section === 'reading-writing').slice(0, 3),
  ];
  const ids = chosen.map((q) => q.questionId);

  const slots: ModuleSlot[] = chosen.map((q) => ({
    questionId: q.questionId,
    questionClass: q.questionClass,
    section: q.section,
    difficulty: q.difficulty,
    kind: q.kind,
    estimatedTimeMaxSec: q.estimatedTime.max,
    toolEligible: q.toolEligible,
  }));

  const ledgers: ShadowEvent[][] = [];
  for (let a = 0; a < attempts; a++) {
    const seal = `demo-${a}`;
    const b = new LedgerBuilder({
      attemptId: asAttemptId(seal),
      sessionId: asSessionId(seal),
      learnerId: asLearnerId('demo-learner'),
      moduleId: 'baseline',
      contentVersion: CONTENT_VERSION,
      plannedQuestionIds: ids,
    });
    const mathIdx = chosen.filter((q) => q.section === 'math').map((q) => q.questionId);
    const rwIdx = chosen.filter((q) => q.section === 'reading-writing').map((q) => q.questionId);
    // Realistic noise: strong at math (~80%), weak at RW (~30%), varied per attempt so
    // per-class rates are well-calibrated rather than a degenerate 100%/0% pattern.
    const mathMiss = mathIdx[a % mathIdx.length];
    const rwHit = rwIdx[a % rwIdx.length];
    for (const q of chosen) {
      const wantCorrect = q.section === 'math' ? q.questionId !== mathMiss : q.questionId === rwHit;
      const ans = answerFor(q, wantCorrect);
      b.present(q.questionId)
        .wait(q.section === 'math' ? 30_000 : 62_000)
        .select(q.questionId, ans)
        .submitQuestion(q.questionId, ans);
    }
    ledgers.push([...b.submitAttempt('completed')]);
  }

  return {
    learnerId: 'demo-learner',
    worlds: 200,
    seedBase: 'demo-seed',
    module: { moduleId: 'baseline', totalTimeSec: 8 * 45, slots },
    ledgers,
  };
}

/** A single-attempt retest bundle taken under the deployed policy (for verify-retest). */
export function makeRetestBundle(deployedPolicyId: string): AttemptBundle {
  const base = makeDemoBundle(1);
  const chosen = [
    ...ALL_QUESTIONS.filter((q) => q.section === 'math').slice(0, 5),
    ...ALL_QUESTIONS.filter((q) => q.section === 'reading-writing').slice(0, 3),
  ];
  const b = new LedgerBuilder({
    attemptId: asAttemptId('retest-0'),
    sessionId: asSessionId('retest-0'),
    learnerId: asLearnerId('demo-learner'),
    moduleId: 'baseline',
    contentVersion: CONTENT_VERSION,
    plannedQuestionIds: chosen.map((q) => q.questionId),
    deployedPolicyId,
  });
  for (const q of chosen) {
    const ans = answerFor(q, q.section === 'math');
    b.present(q.questionId)
      .wait(q.section === 'math' ? 30_000 : 62_000)
      .select(q.questionId, ans)
      .submitQuestion(q.questionId, ans);
  }
  return { ...base, ledgers: [[...b.submitAttempt('completed')]] };
}
