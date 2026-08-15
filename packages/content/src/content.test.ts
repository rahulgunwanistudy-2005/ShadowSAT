import { describe, it, expect } from 'vitest';
import { gradeQuestion } from '@shadowsat/core';
import {
  ALL_QUESTIONS,
  CONTENT_MANIFEST,
  CONTENT_VERSION,
  QUESTION_CLASSES,
  buildManifest,
  getQuestion,
  loadValidatedBank,
  validateBank,
} from './index.js';

describe('content bank', () => {
  it('passes structural validation', () => {
    expect(validateBank(ALL_QUESTIONS)).toEqual([]);
    expect(() => loadValidatedBank()).not.toThrow();
  });

  it('is entirely original provenance', () => {
    for (const q of ALL_QUESTIONS) expect(q.provenance).toBe('original');
  });

  it('has unique question ids', () => {
    const ids = ALL_QUESTIONS.map((q) => q.questionId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('spans several behaviorally meaningful classes', () => {
    expect(QUESTION_CLASSES.length).toBeGreaterThanOrEqual(6);
    for (const cls of QUESTION_CLASSES) {
      expect(ALL_QUESTIONS.some((q) => q.questionClass === cls)).toBe(true);
    }
  });

  it('every correct answer actually grades as correct (self-consistency)', () => {
    for (const q of ALL_QUESTIONS) {
      const submitted =
        q.kind === 'mcq'
          ? ({ kind: 'mcq', choiceId: q.answerKey.correctChoiceId } as const)
          : ({ kind: 'grid-in', value: q.answerKey.acceptable[0]! } as const);
      const graded = gradeQuestion(q, submitted);
      expect(graded.isCorrect, `${q.questionId} should grade its key as correct`).toBe(true);
    }
  });
});

describe('content manifest', () => {
  it('is a deterministic content address', () => {
    const again = buildManifest(ALL_QUESTIONS, CONTENT_VERSION);
    expect(again).toEqual(CONTENT_MANIFEST);
    expect(CONTENT_MANIFEST.bankDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(CONTENT_MANIFEST.count).toBe(ALL_QUESTIONS.length);
  });

  it('matches the committed golden bank digest (drift guard)', () => {
    // If this fails, content changed. Update deliberately and re-verify the change
    // was intended — a silent content edit would corrupt every downstream artifact.
    expect(CONTENT_MANIFEST.bankDigest).toBe(
      '26a1376407f426e613163a61755d61bdea5193000e3b9e803268d2dd94237100',
    );
    expect(CONTENT_MANIFEST.count).toBe(16);
  });

  it('is insensitive to question ordering', () => {
    const reversed = [...ALL_QUESTIONS].reverse();
    expect(buildManifest(reversed, CONTENT_VERSION).bankDigest).toBe(CONTENT_MANIFEST.bankDigest);
  });

  it('changes the entry digest when a question changes', () => {
    const mutated = ALL_QUESTIONS.map((q, i) => (i === 0 ? { ...q, difficulty: 5 as const } : q));
    expect(buildManifest(mutated, CONTENT_VERSION).bankDigest).not.toBe(
      CONTENT_MANIFEST.bankDigest,
    );
  });

  it('resolves questions by id', () => {
    const first = ALL_QUESTIONS[0]!;
    expect(getQuestion(first.questionId)?.questionId).toBe(first.questionId);
  });
});
