import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type EvidenceClass,
  type QuestionFeature,
  type Section,
} from '@shadowsat/contracts';
import { fitTwin } from './fit.js';

let qn = 0;
function qf(
  questionClass: string,
  section: Section,
  correct: boolean,
  activeMs: number,
  opts: Partial<QuestionFeature> = {},
): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass,
    section,
    difficulty: 3,
    position: opts.position ?? 0,
    normalizedPosition: opts.normalizedPosition ?? 0,
    engaged: true,
    answered: true,
    correct,
    activeMs,
    logActiveMs: Math.log(activeMs),
    stalled: false,
    flagged: opts.flagged ?? false,
    revisited: opts.revisited ?? false,
    answerChanged: opts.answerChanged ?? false,
    toolEligible: opts.toolEligible ?? false,
    toolUsed: opts.toolUsed ?? false,
    ...(opts.confidence !== undefined ? { confidence: opts.confidence } : {}),
  };
}

function wrap(
  rows: QuestionFeature[],
  sealedDigest: string,
  evidenceClass: EvidenceClass = EVIDENCE_CLASS.observed,
): AttemptFeatures {
  const answered = rows.filter((r) => r.answered);
  return {
    attemptId: asQuestionId(sealedDigest) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(sealedDigest.padEnd(64, '0')),
    evidenceClass,
    plannedCount: rows.length,
    engagedCount: rows.filter((r) => r.engaged).length,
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

describe('fitTwin — cold start', () => {
  it('reports NO_EVIDENCE for an empty history', () => {
    const twin = fitTwin(asLearnerId('L1'), []);
    expect(twin.evidenceLevel).toBe('NO_EVIDENCE');
    expect(twin.correctnessByClass).toEqual([]);
    expect(twin.supportedDimensions).not.toContain('correctness');
  });

  it('climbs the evidence ladder with observation count', () => {
    const small = fitTwin(asLearnerId('L1'), [
      wrap(
        [qf('math.linear', 'math', true, 30_000), qf('math.linear', 'math', false, 40_000)],
        'a',
      ),
    ]);
    expect(small.evidenceLevel).toBe('INSUFFICIENT');
  });
});

describe('fitTwin — per-class estimates', () => {
  // Strong at math.linear, weak at rw.boundaries.
  const attempts = [0, 1, 2].map((i) =>
    wrap(
      [
        ...Array.from({ length: 5 }, (_, k) =>
          qf('math.linear', 'math', true, 28_000, { position: k, normalizedPosition: k / 9 }),
        ),
        ...Array.from({ length: 5 }, (_, k) =>
          qf('rw.boundaries', 'reading-writing', k < 2, 65_000, {
            position: 5 + k,
            normalizedPosition: (5 + k) / 9,
          }),
        ),
      ],
      `seal-${i}`,
    ),
  );

  it('separates class correctness and shrinks extremes toward global', () => {
    const twin = fitTwin(asLearnerId('L1'), attempts);
    const linear = twin.correctnessByClass.find((c) => c.questionClass === 'math.linear')!;
    const bound = twin.correctnessByClass.find((c) => c.questionClass === 'rw.boundaries')!;
    expect(linear.posterior.mean).toBeGreaterThan(bound.posterior.mean);
    // 15/15 correct is shrunk below 1.0 toward the learner's global rate.
    expect(linear.correct).toBe(15);
    expect(linear.posterior.mean).toBeLessThan(1);
    expect(linear.posterior.mean).toBeGreaterThan(twin.globalCorrectness.mean);
    // Interval brackets the mean.
    expect(linear.posterior.interval.lo).toBeLessThan(linear.posterior.mean);
    expect(linear.posterior.interval.hi).toBeGreaterThan(linear.posterior.mean);
  });

  it('estimates class response-time medians with hierarchical source labels', () => {
    const twin = fitTwin(asLearnerId('L1'), attempts);
    const linear = twin.responseTimeByClass.find((t) => t.key === 'math.linear')!;
    const bound = twin.responseTimeByClass.find((t) => t.key === 'rw.boundaries')!;
    expect(linear.medianMs).toBeGreaterThan(20_000);
    expect(linear.medianMs).toBeLessThan(40_000);
    expect(bound.medianMs).toBeGreaterThan(linear.medianMs);
    expect(linear.source).toBe('class'); // 15 samples ≥ minClassTimeN
  });

  it('is deterministic (stable twin digest)', () => {
    const a = fitTwin(asLearnerId('L1'), attempts);
    const b = fitTwin(asLearnerId('L1'), attempts);
    expect(a.twinDigest).toBe(b.twinDigest);
    expect(a.twinDigest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('fitTwin — gating & firewall', () => {
  it('abstains on unsupported dimensions with reasons', () => {
    const twin = fitTwin(asLearnerId('L1'), [wrap([qf('math.linear', 'math', true, 30_000)], 'a')]);
    const dims = twin.unsupportedDimensions.map((d) => d.dimension);
    expect(dims).toContain('answerChange');
    expect(dims).toContain('lateModule');
    expect(dims).toContain('confidence');
    for (const d of twin.unsupportedDimensions) expect(d.reason.length).toBeGreaterThan(0);
  });

  it('supports answer-change association once both groups have enough evidence', () => {
    const rows = [
      ...Array.from({ length: 6 }, () =>
        qf('math.linear', 'math', true, 30_000, { answerChanged: true }),
      ),
      ...Array.from({ length: 6 }, () =>
        qf('math.linear', 'math', false, 30_000, { answerChanged: false }),
      ),
    ];
    const twin = fitTwin(asLearnerId('L1'), [wrap(rows, 'a')]);
    expect(twin.answerChangeAssociation).toBeDefined();
    expect(twin.supportedDimensions).toContain('answerChange');
    expect(twin.answerChangeAssociation!.deltaMean).toBeGreaterThan(0);
  });

  it('refuses to fit across mixed evidence classes', () => {
    const obs = wrap([qf('math.linear', 'math', true, 30_000)], 'a', EVIDENCE_CLASS.observed);
    const syn = wrap([qf('math.linear', 'math', true, 30_000)], 'b', EVIDENCE_CLASS.synthetic);
    expect(() => fitTwin(asLearnerId('L1'), [obs, syn])).toThrow(/mixed evidence classes/);
  });

  it('propagates the evidence class into the twin', () => {
    const twin = fitTwin(asLearnerId('L1'), [
      wrap([qf('math.linear', 'math', true, 30_000)], 'a', EVIDENCE_CLASS.synthetic),
    ]);
    expect(twin.evidenceClass).toBe('synthetic-engineering-evaluation');
  });
});
