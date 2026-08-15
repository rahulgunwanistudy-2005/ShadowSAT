import { describe, it, expect } from 'vitest';
import {
  asContentVersion,
  asQuestionId,
  type GridInQuestion,
  type McqQuestion,
} from '@shadowsat/contracts';
import { gradeQuestion, questionDigest } from './grader.js';

const mcq: McqQuestion = {
  kind: 'mcq',
  questionId: asQuestionId('q-mcq'),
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

const gridIn: GridInQuestion = {
  kind: 'grid-in',
  questionId: asQuestionId('q-grid'),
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
  prompt: 'value?',
  answerKey: { acceptable: ['0.75', '3/4'], numericTolerance: 0 },
};

describe('gradeQuestion — MCQ', () => {
  it('marks the correct choice correct', () => {
    const g = gradeQuestion(mcq, { kind: 'mcq', choiceId: 'C' });
    expect(g.isCorrect).toBe(true);
    expect(g.isAnswered).toBe(true);
  });
  it('marks a wrong choice incorrect', () => {
    expect(gradeQuestion(mcq, { kind: 'mcq', choiceId: 'A' }).isCorrect).toBe(false);
  });
  it('treats unanswered as answered=false, correct=false', () => {
    const g = gradeQuestion(mcq, { kind: 'unanswered' });
    expect(g.isAnswered).toBe(false);
    expect(g.isCorrect).toBe(false);
  });
  it('does not trust a grid-in answer for an MCQ question', () => {
    expect(gradeQuestion(mcq, { kind: 'grid-in', value: 'C' }).isCorrect).toBe(false);
  });
});

describe('gradeQuestion — grid-in numeric equivalence', () => {
  it('accepts an exact decimal', () => {
    expect(gradeQuestion(gridIn, { kind: 'grid-in', value: '0.75' }).isCorrect).toBe(true);
  });
  it('accepts an equivalent fraction', () => {
    expect(gradeQuestion(gridIn, { kind: 'grid-in', value: '3/4' }).isCorrect).toBe(true);
  });
  it('accepts a fraction equal to a decimal acceptable value', () => {
    // "6/8" == 0.75 numerically, matches the "0.75" acceptable form.
    expect(gradeQuestion(gridIn, { kind: 'grid-in', value: '6/8' }).isCorrect).toBe(true);
  });
  it('rejects a wrong value', () => {
    expect(gradeQuestion(gridIn, { kind: 'grid-in', value: '0.5' }).isCorrect).toBe(false);
  });
  it('respects numericTolerance', () => {
    const tol: GridInQuestion = {
      ...gridIn,
      questionId: asQuestionId('q-tol'),
      answerKey: { acceptable: ['1.0'], numericTolerance: 0.05 },
    };
    expect(gradeQuestion(tol, { kind: 'grid-in', value: '1.03' }).isCorrect).toBe(true);
    expect(gradeQuestion(tol, { kind: 'grid-in', value: '1.2' }).isCorrect).toBe(false);
  });
});

describe('questionDigest', () => {
  it('is stable and changes when content changes', () => {
    expect(questionDigest(mcq)).toBe(questionDigest({ ...mcq }));
    expect(questionDigest(mcq)).not.toBe(
      questionDigest({ ...mcq, answerKey: { correctChoiceId: 'A' } }),
    );
    expect(gradeQuestion(mcq, { kind: 'mcq', choiceId: 'C' }).contentDigest).toBe(
      questionDigest(mcq),
    );
  });
});
