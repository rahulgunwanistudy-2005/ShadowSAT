import {
  EVIDENCE_CLASS,
  asAttemptId,
  asLearnerId,
  asSessionId,
  type ContentVersion,
  type LearnerId,
  type ProvidedAnswer,
  type Question,
  type SealedAttempt,
} from '@shadowsat/contracts';
import { LedgerBuilder, Rng, reconstructAttempt, type QuestionResolver } from '@shadowsat/core';
import { personaParams, type TruthPersona } from './persona.js';

/** Deterministic correct/incorrect answer for a question (for synthetic behavior). */
function answerFor(q: Question, correct: boolean): ProvidedAnswer {
  if (q.kind === 'mcq') {
    if (correct) return { kind: 'mcq', choiceId: q.answerKey.correctChoiceId };
    const wrong = q.choices.find((c) => c.id !== q.answerKey.correctChoiceId)!;
    return { kind: 'mcq', choiceId: wrong.id };
  }
  return { kind: 'grid-in', value: correct ? q.answerKey.acceptable[0]! : '-999999' };
}

export interface SynthOptions {
  readonly stallFactor?: number;
}

/**
 * Generate ONE real-shaped synthetic attempt for a persona over `questions`,
 * sampling response time (log-normal, with stalls) and correctness (Bernoulli)
 * from the persona's TRUE parameters. Returns a sealed attempt tagged
 * `synthetic-engineering-evaluation` — never observed-user-telemetry.
 */
export function synthesizeAttempt(
  persona: TruthPersona,
  questions: readonly Question[],
  seed: string,
  resolver: QuestionResolver,
  contentVersion: ContentVersion,
  opts: SynthOptions = {},
): SealedAttempt {
  const rng = Rng.fromSeed(seed);
  const stallFactor = opts.stallFactor ?? 1.8;
  const learnerId: LearnerId = asLearnerId(`persona:${persona.personaId}`);
  const b = new LedgerBuilder({
    attemptId: asAttemptId(seed),
    sessionId: asSessionId(seed),
    learnerId,
    moduleId: 'eval-module',
    contentVersion,
    plannedQuestionIds: questions.map((q) => q.questionId),
  });

  for (const q of questions) {
    const p = personaParams(persona, q.questionClass);
    let ms = Math.exp(rng.normal(p.logMean, p.logSd));
    if (rng.bernoulli(p.pStall)) ms *= stallFactor;
    const correct = rng.bernoulli(p.pCorrect);
    const answer = answerFor(q, correct);
    b.present(q.questionId)
      .wait(Math.max(1, Math.round(ms)))
      .select(q.questionId, answer)
      .submitQuestion(q.questionId, answer);
  }
  const events = b.submitAttempt('completed');
  const r = reconstructAttempt(events, resolver, { evidenceClass: EVIDENCE_CLASS.synthetic });
  if (!r.ok)
    throw new Error(
      `synthesizeAttempt: reconstruction failed: ${r.problems.map((p) => p.code).join(', ')}`,
    );
  return r.sealed;
}

/** Generate `count` chronological synthetic attempts for a persona. */
export function synthesizeHistory(
  persona: TruthPersona,
  questions: readonly Question[],
  seedBase: string,
  resolver: QuestionResolver,
  contentVersion: ContentVersion,
  count: number,
  opts: SynthOptions = {},
): SealedAttempt[] {
  return Array.from({ length: count }, (_, i) =>
    synthesizeAttempt(
      persona,
      questions,
      `${seedBase}/attempt/${i}`,
      resolver,
      contentVersion,
      opts,
    ),
  );
}
