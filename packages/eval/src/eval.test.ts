import { describe, it, expect } from 'vitest';
import { asLearnerId, type ModuleSlot, type QuestionId } from '@shadowsat/contracts';
import { ALL_QUESTIONS, CONTENT_VERSION, getQuestion } from '@shadowsat/content';
import {
  defineBlueprint,
  extractAttemptFeatures,
  fitTwin,
  generateCandidates,
  NATURAL_POLICY,
  optimizePolicy,
  type QuestionResolver,
} from '@shadowsat/core';
import {
  correctnessRecovery,
  definePersona,
  oracleRank,
  policyRegret,
  synthesizeHistory,
} from './index.js';

const resolver: QuestionResolver = { getQuestion: (id: QuestionId) => getQuestion(id) };
const classesOf = (qs: readonly { questionClass: string }[]): string[] => [
  ...new Set(qs.map((q) => q.questionClass)),
];

function personaUniform(p: number): ReturnType<typeof definePersona> {
  const params = { pCorrect: p, logMean: Math.log(40_000), logSd: 0.3, pStall: 0.05 };
  const byClass = Object.fromEntries(classesOf(ALL_QUESTIONS).map((c) => [c, { ...params }]));
  return definePersona('uniform', byClass, { ...params });
}

describe('estimator recovery under known truth', () => {
  it('recovers the persona’s true correctness as evidence accumulates', () => {
    const persona = personaUniform(0.7);
    const learnerId = asLearnerId('persona:uniform');
    const history = synthesizeHistory(persona, ALL_QUESTIONS, 'rec', resolver, CONTENT_VERSION, 15);
    const features = history.map((s) => extractAttemptFeatures(s, resolver));
    const twin = fitTwin(learnerId, features);

    // Synthetic evidence must stay synthetic through the whole pipeline.
    expect(history[0]!.evidenceClass).toBe('synthetic-engineering-evaluation');
    expect(twin.evidenceClass).toBe('synthetic-engineering-evaluation');

    expect(Math.abs(twin.globalCorrectness.mean - 0.7)).toBeLessThan(0.06);
    expect(correctnessRecovery(twin, persona).correctnessMae).toBeLessThan(0.08);
  });

  it('is noisier with little data than with lots', () => {
    const persona = personaUniform(0.65);
    const learnerId = asLearnerId('persona:uniform');
    const fitError = (n: number): number => {
      const hist = synthesizeHistory(persona, ALL_QUESTIONS, 'noise', resolver, CONTENT_VERSION, n);
      const twin = fitTwin(
        learnerId,
        hist.map((s) => extractAttemptFeatures(s, resolver)),
      );
      return Math.abs(twin.globalCorrectness.mean - 0.65);
    };
    expect(fitError(20)).toBeLessThan(0.05);
  });
});

describe('policy regret under known truth', () => {
  // A slow, capable persona: ~70s/item at ~75% accuracy.
  const slow = (() => {
    const params = { pCorrect: 0.75, logMean: Math.log(70_000), logSd: 0.25, pStall: 0.05 };
    const byClass = Object.fromEntries(classesOf(ALL_QUESTIONS).map((c) => [c, { ...params }]));
    return definePersona('slow', byClass, { ...params });
  })();

  const questions = ALL_QUESTIONS.slice(0, 8);
  const slots: ModuleSlot[] = questions.map((q) => ({
    questionId: q.questionId,
    questionClass: q.questionClass,
    section: q.section,
    difficulty: q.difficulty,
    kind: q.kind,
    estimatedTimeMaxSec: q.estimatedTime.max,
    toolEligible: q.toolEligible,
  }));
  // Tight budget (~12s/item) vs ~70s natural solve time → completion matters a lot.
  const tight = defineBlueprint('tight', slots, 96);

  it('the engine’s fitted choice is near the oracle-best (low regret)', () => {
    const learnerId = asLearnerId('persona:slow');
    const history = synthesizeHistory(slow, questions, 'reg', resolver, CONTENT_VERSION, 6);
    const twin = fitTwin(
      learnerId,
      history.map((s) => extractAttemptFeatures(s, resolver)),
    );
    const candidates = generateCandidates(twin, tight);
    const decision = optimizePolicy(twin, tight, candidates, NATURAL_POLICY, {
      worlds: 300,
      seedBase: 'opt',
    });

    const req = { worlds: 300, seedBase: 'oracle' };
    const ranked = oracleRank(slow, tight, candidates, req);
    // Under real time pressure the true-best policy is NOT the natural one.
    expect(ranked[0]!.policyId).not.toBe(NATURAL_POLICY.policyId);

    const regret = policyRegret(slow, tight, candidates, decision.selectedPolicyId, req);
    expect(regret).toBeLessThan(0.6); // within a fraction of one correct item of optimal
    expect(decision.action).toBe('SWITCH_POLICY');
  });
});
