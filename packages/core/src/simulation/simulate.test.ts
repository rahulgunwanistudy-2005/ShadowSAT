import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type ModuleSlot,
  type QuestionFeature,
  type SimResult,
} from '@shadowsat/contracts';
import { fitTwin } from '../twin/fit.js';
import { defineBlueprint } from './blueprint.js';
import { definePolicy, NATURAL_POLICY } from '../policy/policy.js';
import { runSimulations } from './simulate.js';

let qn = 0;
function linearFeature(correct: boolean, activeMs: number): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass: 'math.linear',
    section: 'math',
    difficulty: 2,
    position: 0,
    normalizedPosition: 0,
    engaged: true,
    answered: true,
    correct,
    activeMs,
    logActiveMs: Math.log(activeMs),
    stalled: false,
    flagged: false,
    revisited: false,
    answerChanged: false,
    toolEligible: false,
    toolUsed: false,
  };
}

function attempt(seal: string): AttemptFeatures {
  const rows = Array.from({ length: 6 }, (_, i) => linearFeature(i < 5, 30_000));
  return {
    attemptId: asQuestionId(seal) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(seal.padEnd(64, '0')),
    evidenceClass: EVIDENCE_CLASS.observed,
    plannedCount: 6,
    engagedCount: 6,
    answeredCount: 6,
    unansweredCount: 0,
    correctCount: 5,
    completionRate: 1,
    stallCount: 0,
    questionFeatures: rows,
    featureConfigDigest: asSha256Hex('c'.repeat(64)),
    featuresDigest: asSha256Hex('f'.repeat(64)),
  };
}

const twin = fitTwin(asLearnerId('L1'), ['a', 'b', 'c'].map(attempt));

const slot = (id: string): ModuleSlot => ({
  questionId: asQuestionId(id),
  questionClass: 'math.linear',
  section: 'math',
  difficulty: 2,
  kind: 'mcq',
  estimatedTimeMaxSec: 40,
  toolEligible: false,
});
const slots = Array.from({ length: 6 }, (_, i) => slot(`s${i}`));

const mean = (rs: readonly SimResult[], f: (r: SimResult) => number): number =>
  rs.reduce((s, r) => s + f(r), 0) / rs.length;

describe('runSimulations — provenance & invariants', () => {
  const blueprint = defineBlueprint('m-loose', slots, 600);
  const batch = runSimulations(twin, blueprint, NATURAL_POLICY, { worlds: 200, seedBase: 'seed' });

  it('executes exactly the requested world count (no theater)', () => {
    expect(batch.worlds).toBe(200);
    expect(batch.results.length).toBe(200);
  });

  it('holds per-result invariants', () => {
    for (const r of batch.results) {
      expect(r.answered + r.unanswered).toBe(6);
      expect(r.correct).toBeLessThanOrEqual(r.answered);
      expect(r.timeReserveSec).toBeGreaterThanOrEqual(0);
      expect(r.correct).toBeGreaterThanOrEqual(0);
    }
  });

  it('is fully reproducible for a given seed base', () => {
    const again = runSimulations(twin, blueprint, NATURAL_POLICY, {
      worlds: 200,
      seedBase: 'seed',
    });
    expect(again.results).toEqual(batch.results);
  });

  it('rejects non-positive world counts', () => {
    expect(() =>
      runSimulations(twin, blueprint, NATURAL_POLICY, { worlds: 0, seedBase: 's' }),
    ).toThrow();
  });

  it('a strong learner answers and gets most items right with ample time', () => {
    expect(mean(batch.results, (r) => r.answered)).toBeGreaterThan(5.5);
    expect(mean(batch.results, (r) => r.correct)).toBeGreaterThan(3.5);
  });
});

describe('runSimulations — policy effects under time pressure', () => {
  const tight = defineBlueprint('m-tight', slots, 66); // ~11s/item; natural ~30s/item
  const natural = runSimulations(twin, tight, NATURAL_POLICY, { worlds: 300, seedBase: 'p' });

  it('a time-cap policy improves completion vs natural when time is scarce', () => {
    const capped = definePolicy('Cap 10s guess', [
      { kind: 'time-cap', capSec: 10, onCap: 'guess' },
    ]);
    const cappedBatch = runSimulations(twin, tight, capped, { worlds: 300, seedBase: 'p' });
    expect(mean(cappedBatch.results, (r) => r.answered)).toBeGreaterThan(
      mean(natural.results, (r) => r.answered),
    );
  });

  it('endgame guessing leaves fewer items unanswered', () => {
    const endgame = definePolicy('Endgame guess', [
      { kind: 'endgame-guess', whenRemainingSec: 40 },
    ]);
    const endgameBatch = runSimulations(twin, tight, endgame, { worlds: 300, seedBase: 'p' });
    expect(mean(endgameBatch.results, (r) => r.unanswered)).toBeLessThan(
      mean(natural.results, (r) => r.unanswered),
    );
  });
});
