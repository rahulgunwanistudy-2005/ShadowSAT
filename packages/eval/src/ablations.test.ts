import { describe, it, expect } from 'vitest';
import { type ModuleSlot, type QuestionId } from '@shadowsat/contracts';
import { ALL_QUESTIONS, CONTENT_VERSION, getQuestion } from '@shadowsat/content';
import {
  DEFAULT_OBJECTIVE,
  DEFAULT_TWIN_CONFIG,
  defineBlueprint,
  type QuestionResolver,
} from '@shadowsat/core';
import {
  correctnessRecovery,
  definePersona,
  fitAndDecide,
  fitTwinFrom,
  highestMeanPolicy,
  policyRegret,
} from './index.js';

const resolver: QuestionResolver = { getQuestion: (id: QuestionId) => getQuestion(id) };
const classes = [...new Set(ALL_QUESTIONS.map((q) => q.questionClass))];

function persona(pCorrect: number, logMeanSec: number): ReturnType<typeof definePersona> {
  const params = { pCorrect, logMean: Math.log(logMeanSec * 1000), logSd: 0.3, pStall: 0.05 };
  const byClass = Object.fromEntries(classes.map((c) => [c, { ...params }]));
  return definePersona('abl', byClass, { ...params });
}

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
const tight = defineBlueprint('tight', slots, 96);

describe('ablation: hierarchical shrinkage earns its keep', () => {
  it('reduces per-class recovery error on sparse data vs no shrinkage', () => {
    const p = persona(0.7, 40);
    const withShrink = fitTwinFrom(p, ALL_QUESTIONS, resolver, CONTENT_VERSION, 2, 'abl-s');
    const noShrink = fitTwinFrom(p, ALL_QUESTIONS, resolver, CONTENT_VERSION, 2, 'abl-s', {
      ...DEFAULT_TWIN_CONFIG,
      correctnessShrink: 0,
    });
    const eShrink = correctnessRecovery(withShrink, p).correctnessMae;
    const eNone = correctnessRecovery(noShrink, p).correctnessMae;
    expect(eShrink).toBeLessThanOrEqual(eNone);
  });
});

describe('baseline: robust optimizer vs naive highest-mean', () => {
  it('robust selection is at least as good as highest-mean under the objective', () => {
    const p = persona(0.6, 70); // capable but slow → completion + variance matter
    const { twin, candidates, decision } = fitAndDecide(
      p,
      questions,
      tight,
      resolver,
      CONTENT_VERSION,
      { attempts: 6, worlds: 200, seedBase: 'rob' },
    );
    expect(decision.action).toBe('SWITCH_POLICY');
    const naive = highestMeanPolicy(twin, tight, candidates, { worlds: 200, seedBase: 'rob' });

    const req = { worlds: 250, seedBase: 'oracle' };
    const robustRegret = policyRegret(p, tight, candidates, decision.selectedPolicyId, req);
    const naiveRegret = policyRegret(p, tight, candidates, naive.policyId, req);
    expect(robustRegret).toBeLessThanOrEqual(naiveRegret + 0.15);
  });
});

describe('sensitivity: decision stability across objective weights', () => {
  const p = persona(0.6, 70);

  it('keeps the SWITCH decision across a reasonable switch-probability band', () => {
    for (const minSwitchProbability of [0.5, 0.55, 0.6, 0.7]) {
      const { decision } = fitAndDecide(p, questions, tight, resolver, CONTENT_VERSION, {
        attempts: 6,
        worlds: 200,
        seedBase: 'sens',
        objective: { ...DEFAULT_OBJECTIVE, minSwitchProbability },
      });
      expect(decision.action).toBe('SWITCH_POLICY');
    }
  });

  it('abstains (COLLECT_MORE_EVIDENCE) only under an extreme confidence demand', () => {
    const { decision } = fitAndDecide(p, questions, tight, resolver, CONTENT_VERSION, {
      attempts: 6,
      worlds: 200,
      seedBase: 'sens',
      objective: { ...DEFAULT_OBJECTIVE, minSwitchProbability: 0.999 },
    });
    expect(decision.action).toBe('COLLECT_MORE_EVIDENCE');
  });

  it('keeps a stable selection across a band of variance weights', () => {
    const selected = [0.1, 0.25, 0.4].map(
      (lambdaSd) =>
        fitAndDecide(p, questions, tight, resolver, CONTENT_VERSION, {
          attempts: 6,
          worlds: 200,
          seedBase: 'sens',
          objective: { ...DEFAULT_OBJECTIVE, lambdaSd },
        }).decision.selectedPolicyId,
    );
    expect(new Set(selected).size).toBe(1); // stable choice
  });
});
