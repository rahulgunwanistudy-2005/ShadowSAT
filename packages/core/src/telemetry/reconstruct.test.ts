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
  type QuestionId,
  type ShadowEvent,
} from '@shadowsat/contracts';
import { LedgerBuilder } from './ledger-builder.js';
import { reconstructAttempt, validateLedger, type QuestionResolver } from './reconstruct.js';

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
  difficulty: 2,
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

function builder(planned: readonly QuestionId[] = [q1.questionId, q2.questionId]): LedgerBuilder {
  return new LedgerBuilder({
    attemptId: asAttemptId('a1'),
    sessionId: asSessionId('s1'),
    learnerId: asLearnerId('L1'),
    moduleId: 'm1',
    contentVersion: asContentVersion('t'),
    plannedQuestionIds: planned,
  });
}

describe('reconstructAttempt — happy path', () => {
  const events = builder()
    .present(q1.questionId)
    .wait(15_000)
    .select(q1.questionId, { kind: 'mcq', choiceId: 'C' })
    .submitQuestion(q1.questionId, { kind: 'mcq', choiceId: 'C' })
    .present(q2.questionId)
    .wait(30_000)
    .select(q2.questionId, { kind: 'grid-in', value: '5' })
    .change(q2.questionId, { kind: 'grid-in', value: '5' }, { kind: 'grid-in', value: '7' })
    .submitQuestion(q2.questionId, { kind: 'grid-in', value: '7' })
    .wait(1000)
    .submitAttempt('completed');

  it('grades questions from content, never the client', () => {
    const r = reconstructAttempt(events, resolver);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [r1, r2] = r.sealed.questions;
    expect(r1!.outcome.isCorrect).toBe(true);
    expect(r2!.outcome.isCorrect).toBe(true);
    expect(r2!.answerChanges).toBe(1);
    expect(r.sealed.endReason).toBe('completed');
    expect(r.sealed.evidenceClass).toBe('observed-user-telemetry');
  });

  it('computes active time from monotonic visit durations', () => {
    const r = reconstructAttempt(events, resolver);
    if (!r.ok) throw new Error('expected ok');
    const [r1, r2] = r.sealed.questions;
    expect(r1!.activeMs).toBe(15_000);
    expect(r2!.activeMs).toBe(31_000);
    expect(r1!.visits).toBe(1);
  });

  it('is deterministic: same ledger → same sealed digest, regardless of input order', () => {
    const a = reconstructAttempt(events, resolver);
    const shuffled = [...events].reverse();
    const b = reconstructAttempt(shuffled, resolver);
    if (!a.ok || !b.ok) throw new Error('expected ok');
    expect(a.sealed.sealedDigest).toBe(b.sealed.sealedDigest);
    expect(a.sealed.sealedDigest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('reconstructAttempt — behavioral aggregation', () => {
  it('counts revisits and sums their active time', () => {
    const events = builder()
      .present(q1.questionId)
      .wait(5000)
      .present(q2.questionId)
      .wait(8000)
      .present(q1.questionId) // revisit q1
      .wait(4000)
      .select(q1.questionId, { kind: 'mcq', choiceId: 'C' })
      .submitAttempt('completed');
    const r = reconstructAttempt(events, resolver);
    if (!r.ok) throw new Error('expected ok');
    const rec1 = r.sealed.questions.find((q) => q.questionId === q1.questionId)!;
    expect(rec1.visits).toBe(2);
    expect(rec1.activeMs).toBe(9000);
  });

  it('records flags, tools, confidence, and treats unreached questions as unanswered', () => {
    const events = builder()
      .present(q2.questionId)
      .flag(q2.questionId, true)
      .tool(q2.questionId, 'calculator')
      .confidence(q2.questionId, 0.4)
      .wait(2000)
      .submitAttempt('time-expired');
    const r = reconstructAttempt(events, resolver);
    if (!r.ok) throw new Error('expected ok');
    const rec2 = r.sealed.questions.find((q) => q.questionId === q2.questionId)!;
    const rec1 = r.sealed.questions.find((q) => q.questionId === q1.questionId)!;
    expect(rec2.flaggedAtEnd).toBe(true);
    expect(rec2.toolInvocations).toBe(1);
    expect(rec2.confidence).toBe(0.4);
    expect(rec2.outcome.isAnswered).toBe(false);
    expect(rec1.visits).toBe(0);
    expect(rec1.outcome.isAnswered).toBe(false);
  });
});

describe('validateLedger — tamper & structural guards', () => {
  const good = builder().present(q1.questionId).wait(1000).submitAttempt('completed');

  it('accepts a well-formed ledger', () => {
    expect(validateLedger(good, resolver)).toEqual([]);
  });

  it('rejects an empty ledger', () => {
    expect(validateLedger([], resolver)[0]?.code).toBe('empty-ledger');
  });

  it('detects a duplicated sequence', () => {
    const tampered = [...good, { ...good[1]! }] as ShadowEvent[];
    const codes = validateLedger(tampered, resolver).map((p) => p.code);
    expect(codes).toContain('duplicate-sequence');
  });

  it('detects non-monotonic time', () => {
    const copy = good.map((e, i) =>
      i === 1 ? ({ ...e, clientMonotonicMs: -5 } as ShadowEvent) : e,
    );
    const codes = validateLedger(copy, resolver).map((p) => p.code);
    expect(codes).toContain('bad-monotonic');
  });

  it('detects a reference to an unplanned question', () => {
    const events = builder([q1.questionId]) // q2 not planned
      .present(q2.questionId)
      .wait(1000)
      .submitAttempt('completed');
    const codes = validateLedger(events, resolver).map((p) => p.code);
    expect(codes).toContain('unplanned-question');
  });

  it('rejects a ledger not starting with AttemptStarted', () => {
    const codes = validateLedger(good.slice(1), resolver).map((p) => p.code);
    expect(codes).toContain('non-contiguous-sequence');
    expect(codes).toContain('missing-start');
  });

  it('reconstruction returns ok:false when validation fails', () => {
    const r = reconstructAttempt([], resolver);
    expect(r.ok).toBe(false);
  });
});
