import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type QuestionFeature,
  type Section,
} from '@shadowsat/contracts';
import { evaluateFidelity, policySearchGate } from './evaluate.js';

let qn = 0;
function qf(
  questionClass: string,
  section: Section,
  correct: boolean,
  activeMs: number,
): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass,
    section,
    difficulty: 3,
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

function wrap(rows: QuestionFeature[], seal: string): AttemptFeatures {
  const answered = rows.filter((r) => r.answered);
  return {
    attemptId: asQuestionId(seal) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(seal.padEnd(64, '0')),
    evidenceClass: EVIDENCE_CLASS.observed,
    plannedCount: rows.length,
    engagedCount: rows.length,
    answeredCount: answered.length,
    unansweredCount: rows.length - answered.length,
    correctCount: answered.filter((r) => r.correct).length,
    completionRate: answered.length / rows.length,
    stallCount: 0,
    questionFeatures: rows,
    featureConfigDigest: asSha256Hex('c'.repeat(64)),
    featuresDigest: asSha256Hex('f'.repeat(64)),
  };
}

/** A consistent learner: reliably correct on linear, reliably wrong on boundaries. */
function consistentAttempt(seal: string): AttemptFeatures {
  return wrap(
    [
      ...Array.from({ length: 6 }, () => qf('math.linear', 'math', true, 30_000)),
      ...Array.from({ length: 6 }, () => qf('rw.boundaries', 'reading-writing', false, 60_000)),
    ],
    seal,
  );
}

describe('evaluateFidelity — abstention', () => {
  it('abstains with a single attempt (no prequential fold)', () => {
    const report = evaluateFidelity(asLearnerId('L1'), [consistentAttempt('a')]);
    expect(report.status).toBe('INSUFFICIENT_EVIDENCE');
    expect(report.foldCount).toBe(0);
    const gate = policySearchGate(report);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toContain('COLLECT_MORE_EVIDENCE');
  });

  it('abstains when held-out predictions are too few', () => {
    // 2 attempts × 2 answered each → only 2 predictions < minPredictions(12).
    const tiny = (s: string) =>
      wrap([qf('math.linear', 'math', true, 30_000), qf('math.linear', 'math', true, 30_000)], s);
    const report = evaluateFidelity(asLearnerId('L1'), [tiny('a'), tiny('b')]);
    expect(report.status).toBe('INSUFFICIENT_EVIDENCE');
    expect(report.foldCount).toBe(1);
  });
});

describe('evaluateFidelity — adequate fit', () => {
  const attempts = ['a', 'b', 'c', 'd', 'e'].map(consistentAttempt);

  it('passes and unlocks policy search for a predictable learner', () => {
    const report = evaluateFidelity(asLearnerId('L1'), attempts);
    expect(report.foldCount).toBe(4);
    expect(report.metrics.answeredPredicted).toBeGreaterThanOrEqual(12);
    expect(report.metrics.brier!).toBeLessThan(0.28);
    expect(report.status).toBe('FIT_ADEQUATE');
    expect(report.contextsCovered).toContain('math.linear');
    expect(report.metrics.timeIntervalCoverage!).toBeGreaterThan(0.5);
    expect(policySearchGate(report).allowed).toBe(true);
  });

  it('is deterministic', () => {
    const a = evaluateFidelity(asLearnerId('L1'), attempts);
    const b = evaluateFidelity(asLearnerId('L1'), attempts);
    expect(a.fidelityDigest).toBe(b.fidelityDigest);
  });

  it('reports FIT_POOR under strict thresholds', () => {
    const report = evaluateFidelity(asLearnerId('L1'), attempts, {
      intervalMass: 0.9,
      minPredictions: 12,
      calibrationBins: 5,
      brierAdequateMax: 0.0001,
      eceAdequateMax: 0.0001,
    });
    expect(report.status).toBe('FIT_POOR');
    expect(policySearchGate(report).allowed).toBe(false);
  });
});
