import type { AttemptFeatures, QuestionFeature, SealedAttempt } from '@shadowsat/contracts';
import type { QuestionResolver } from '../telemetry/reconstruct.js';
import { digest } from '../canonical/digest.js';
import { DEFAULT_FEATURE_CONFIG, type FeatureConfig } from './config.js';

/**
 * Deterministically extract behavioral features from a sealed attempt. Pure: the
 * same sealed attempt + content + config always yields the same feature digest.
 * Content metadata (section/difficulty/time band/tool eligibility) is read via the
 * injected resolver so this stays independent of the content package.
 */
export function extractAttemptFeatures(
  sealed: SealedAttempt,
  resolver: QuestionResolver,
  config: FeatureConfig = DEFAULT_FEATURE_CONFIG,
): AttemptFeatures {
  const plannedCount = sealed.questions.length;
  const denom = plannedCount > 1 ? plannedCount - 1 : 1;

  const questionFeatures: QuestionFeature[] = sealed.questions.map((rec) => {
    const q = resolver.getQuestion(rec.questionId);
    if (!q) {
      throw new Error(`extractAttemptFeatures: unresolved content ${rec.questionId as string}`);
    }
    const engaged = rec.visits > 0;
    const answered = rec.outcome.isAnswered;
    const stallThresholdMs = q.estimatedTime.max * 1000 * config.stallFactor;

    const base: QuestionFeature = {
      questionId: rec.questionId,
      questionClass: rec.questionClass,
      section: q.section,
      difficulty: q.difficulty,
      position: rec.position,
      normalizedPosition: plannedCount > 1 ? rec.position / denom : 0,
      engaged,
      answered,
      correct: rec.outcome.isCorrect,
      activeMs: rec.activeMs,
      flagged: rec.flaggedAtEnd,
      revisited: rec.visits > 1,
      answerChanged: rec.answerChanges > 0,
      toolEligible: q.toolEligible,
      toolUsed: rec.toolInvocations > 0,
    };

    return {
      ...base,
      ...(engaged && rec.activeMs > 0 ? { logActiveMs: Math.log(rec.activeMs) } : {}),
      ...(engaged ? { stalled: rec.activeMs > stallThresholdMs } : {}),
      ...(rec.confidence !== undefined ? { confidence: rec.confidence } : {}),
    };
  });

  const engagedCount = questionFeatures.filter((f) => f.engaged).length;
  const answeredCount = questionFeatures.filter((f) => f.answered).length;
  const correctCount = questionFeatures.filter((f) => f.correct).length;
  const stallCount = questionFeatures.filter((f) => f.stalled === true).length;

  const featureConfigDigest = digest(config);

  const withoutDigest = {
    attemptId: sealed.attemptId,
    learnerId: sealed.learnerId,
    contentVersion: sealed.contentVersion,
    sealedDigest: sealed.sealedDigest,
    evidenceClass: sealed.evidenceClass,
    plannedCount,
    engagedCount,
    answeredCount,
    unansweredCount: plannedCount - answeredCount,
    correctCount,
    completionRate: plannedCount > 0 ? answeredCount / plannedCount : 0,
    stallCount,
    questionFeatures,
    featureConfigDigest,
  } satisfies Omit<AttemptFeatures, 'featuresDigest'>;

  return { ...withoutDigest, featuresDigest: digest(withoutDigest) };
}
