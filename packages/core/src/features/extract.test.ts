import { describe, it, expect } from 'vitest';
import {
  asAttemptId,
  asContentVersion,
  asLearnerId,
  asQuestionId,
  asSessionId,
  type GridInQuestion,
  type McqQuestion,
  type Question,
} from '@shadowsat/contracts';
import { LedgerBuilder } from '../telemetry/ledger-builder.js';
import { reconstructAttempt, type QuestionResolver } from '../telemetry/reconstruct.js';
import { extractAttemptFeatures } from './extract.js';

const q1: McqQuestion = {
  kind: 'mcq',
  questionId: asQuestionId('q1'),
  contentVersion: asContentVersion('t'),
  section: 'math',
  domain: 'algebra',
  skill: 'linear',
  questionClass: 'math.linear',
  difficulty: 2,
  estimatedTime: { min: 20, max: 40 },
  toolEligible: false,
  representationTags: ['equation'],
  provenance: 'original',
  prompt: 'x?',
  choices: [
    { id: 'A', text: '1' },
    { id: 'B', text: '2' },
    { id: 'C', text: '3' },
    { id: 'D', text: '4' },
  ],
  answerKey: { correctChoiceId: 'C' },
};

const q2: GridInQuestion = {
  kind: 'grid-in',
  questionId: asQuestionId('q2'),
  contentVersion: asContentVersion('t'),
  section: 'math',
  domain: 'algebra',
  skill: 'linear',
  questionClass: 'math.linear',
  difficulty: 3,
  estimatedTime: { min: 20, max: 40 },
  toolEligible: true,
  representationTags: ['equation'],
  provenance: 'original',
  prompt: 'y?',
  answerKey: { acceptable: ['7'], numericTolerance: 0 },
};

const resolver: QuestionResolver = {
  getQuestion: (id) => (({ q1, q2 }) as Record<string, Question>)[id as string],
};

function seal(build: (b: LedgerBuilder) => readonly import('@shadowsat/contracts').ShadowEvent[]) {
  const b = new LedgerBuilder({
    attemptId: asAttemptId('a1'),
    sessionId: asSessionId('s1'),
    learnerId: asLearnerId('L1'),
    moduleId: 'm1',
    contentVersion: asContentVersion('t'),
    plannedQuestionIds: [q1.questionId, q2.questionId],
  });
  const events = build(b);
  const r = reconstructAttempt(events, resolver);
  if (!r.ok) throw new Error('reconstruction failed: ' + JSON.stringify(r.problems));
  return r.sealed;
}

describe('extractAttemptFeatures', () => {
  it('is deterministic (stable feature digest)', () => {
    const sealed = seal((b) =>
      b
        .present(q1.questionId)
        .wait(15_000)
        .select(q1.questionId, { kind: 'mcq', choiceId: 'C' })
        .submitQuestion(q1.questionId, { kind: 'mcq', choiceId: 'C' })
        .present(q2.questionId)
        .wait(20_000)
        .submitAttempt('completed'),
    );
    const a = extractAttemptFeatures(sealed, resolver);
    const b = extractAttemptFeatures(sealed, resolver);
    expect(a.featuresDigest).toBe(b.featuresDigest);
    expect(a.featuresDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('computes rollups and treats missing evidence as undefined, not zero', () => {
    const sealed = seal((b) =>
      b
        .present(q1.questionId)
        .wait(15_000)
        .select(q1.questionId, { kind: 'mcq', choiceId: 'C' })
        .submitQuestion(q1.questionId, { kind: 'mcq', choiceId: 'C' })
        // q2 never presented → unengaged, unanswered
        .submitAttempt('time-expired'),
    );
    const f = extractAttemptFeatures(sealed, resolver);
    expect(f.plannedCount).toBe(2);
    expect(f.answeredCount).toBe(1);
    expect(f.unansweredCount).toBe(1);
    expect(f.correctCount).toBe(1);
    expect(f.completionRate).toBe(0.5);

    const f1 = f.questionFeatures.find((x) => x.questionId === q1.questionId)!;
    const f2 = f.questionFeatures.find((x) => x.questionId === q2.questionId)!;
    expect(f1.logActiveMs).toBeCloseTo(Math.log(15_000), 6);
    expect(f1.stalled).toBe(false);
    expect(f2.engaged).toBe(false);
    expect(f2.logActiveMs).toBeUndefined();
    expect(f2.stalled).toBeUndefined();
    expect(f1.normalizedPosition).toBe(0);
    expect(f2.normalizedPosition).toBe(1);
  });

  it('flags a stall when active time exceeds the content-adjusted threshold', () => {
    // threshold = estimatedTime.max(40) * 1000 * stallFactor(1.5) = 60_000 ms
    const sealed = seal((b) =>
      b
        .present(q1.questionId)
        .wait(70_000)
        .select(q1.questionId, { kind: 'mcq', choiceId: 'A' })
        .submitQuestion(q1.questionId, { kind: 'mcq', choiceId: 'A' })
        .present(q2.questionId)
        .wait(1000)
        .submitAttempt('completed'),
    );
    const f = extractAttemptFeatures(sealed, resolver);
    const f1 = f.questionFeatures.find((x) => x.questionId === q1.questionId)!;
    expect(f1.stalled).toBe(true);
    expect(f1.correct).toBe(false);
    expect(f.stallCount).toBe(1);
  });

  it('propagates flag / change / tool / confidence signals', () => {
    const sealed = seal((b) =>
      b
        .present(q2.questionId)
        .flag(q2.questionId, true)
        .tool(q2.questionId, 'calculator')
        .confidence(q2.questionId, 0.7)
        .wait(10_000)
        .select(q2.questionId, { kind: 'grid-in', value: '5' })
        .change(q2.questionId, { kind: 'grid-in', value: '5' }, { kind: 'grid-in', value: '7' })
        .submitQuestion(q2.questionId, { kind: 'grid-in', value: '7' })
        .submitAttempt('completed'),
    );
    const f2 = extractAttemptFeatures(sealed, resolver).questionFeatures.find(
      (x) => x.questionId === q2.questionId,
    )!;
    expect(f2.flagged).toBe(true);
    expect(f2.toolUsed).toBe(true);
    expect(f2.toolEligible).toBe(true);
    expect(f2.answerChanged).toBe(true);
    expect(f2.confidence).toBe(0.7);
    expect(f2.correct).toBe(true);
  });
});
