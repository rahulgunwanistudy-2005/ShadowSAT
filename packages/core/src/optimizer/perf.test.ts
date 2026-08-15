import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type ModuleSlot,
  type QuestionFeature,
} from '@shadowsat/contracts';
import { fitTwin } from '../twin/fit.js';
import { defineBlueprint } from '../simulation/blueprint.js';
import { runSimulations } from '../simulation/simulate.js';
import { definePolicy, NATURAL_POLICY } from '../policy/policy.js';
import { optimizePolicy } from './optimize.js';

let qn = 0;
function feat(cls: string, correct: boolean, ms: number): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass: cls,
    section: 'math',
    difficulty: 2,
    position: 0,
    normalizedPosition: 0,
    engaged: true,
    answered: true,
    correct,
    activeMs: ms,
    logActiveMs: Math.log(ms),
    stalled: false,
    flagged: false,
    revisited: false,
    answerChanged: false,
    toolEligible: false,
    toolUsed: false,
  };
}
function wrap(rows: QuestionFeature[], seal: string): AttemptFeatures {
  return {
    attemptId: asQuestionId(seal) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(seal.padEnd(64, '0')),
    evidenceClass: EVIDENCE_CLASS.observed,
    plannedCount: rows.length,
    engagedCount: rows.length,
    answeredCount: rows.length,
    unansweredCount: 0,
    correctCount: rows.filter((r) => r.correct).length,
    completionRate: 1,
    stallCount: 0,
    questionFeatures: rows,
    featureConfigDigest: asSha256Hex('c'.repeat(64)),
    featuresDigest: asSha256Hex('f'.repeat(64)),
  };
}

const twin = fitTwin(
  asLearnerId('L1'),
  [0, 1, 2].map((i) =>
    wrap(
      Array.from({ length: 6 }, (_, k) => feat('math.linear', k < 5, 30_000)),
      `s${i}`,
    ),
  ),
);
const slots: ModuleSlot[] = Array.from({ length: 6 }, (_, i) => ({
  questionId: asQuestionId(`s${i}`),
  questionClass: 'math.linear',
  section: 'math',
  difficulty: 2,
  kind: 'mcq',
  estimatedTimeMaxSec: 40,
  toolEligible: false,
}));
const blueprint = defineBlueprint('m', slots, 66);
const req = { worlds: 300, seedBase: 'perf' };

describe('optimizer performance & equivalence', () => {
  it('produces byte-identical distributions to per-policy runSimulations (paired reuse)', () => {
    const cap = definePolicy('cap', [{ kind: 'time-cap', capSec: 10, onCap: 'guess' }]);
    const decision = optimizePolicy(twin, blueprint, [cap], NATURAL_POLICY, req);

    for (const policy of [NATURAL_POLICY, cap]) {
      const batch = runSimulations(twin, blueprint, policy, req);
      const independentMean =
        batch.results.reduce((s, r) => s + r.correct, 0) / batch.results.length;
      const fromOptimizer = decision.rankings.find(
        (r) => r.policyId === policy.policyId,
      )!.correctMean;
      expect(fromOptimizer).toBe(independentMean); // exact — semantics preserved
    }
  });

  it('evaluates a full candidate set within the local time budget', () => {
    const candidates = [
      NATURAL_POLICY,
      definePolicy('a', [{ kind: 'time-cap', capSec: 10, onCap: 'guess' }]),
      definePolicy('b', [{ kind: 'reserve-review', seconds: 30 }]),
      definePolicy('c', [{ kind: 'endgame-guess', whenRemainingSec: 20 }]),
      definePolicy('d', [{ kind: 'time-cap', capSec: 8, onCap: 'skip-flag' }]),
    ];
    const start = performance.now();
    optimizePolicy(twin, blueprint, candidates, NATURAL_POLICY, {
      worlds: 500,
      seedBase: 'budget',
    });
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(3000); // generous local budget
  });
});
