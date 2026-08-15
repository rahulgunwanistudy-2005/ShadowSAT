import {
  ENGINE_VERSION,
  type AttemptFeatures,
  type FidelityMetrics,
  type FidelityReport,
  type FidelityStatus,
  type LearnerId,
  type TimeEstimate,
  type TwinSnapshot,
  type UnsupportedDimension,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { fitTwin } from '../twin/fit.js';
import { DEFAULT_TWIN_CONFIG, type TwinConfig } from '../twin/config.js';
import { normalQuantile } from '../twin/stats.js';
import { DEFAULT_FIDELITY_CONFIG, type FidelityConfig } from './config.js';

function classCorrectness(twin: TwinSnapshot, cls: string): number {
  return (
    twin.correctnessByClass.find((c) => c.questionClass === cls)?.posterior.mean ??
    twin.globalCorrectness.mean
  );
}

function classTime(twin: TwinSnapshot, cls: string): TimeEstimate {
  return twin.responseTimeByClass.find((t) => t.key === cls) ?? twin.globalResponseTime;
}

/** Expected calibration error over equal-width probability bins. */
function expectedCalibrationError(pairs: readonly [number, number][], bins: number): number {
  if (pairs.length === 0) return 0;
  const binPred = new Array(bins).fill(0);
  const binAct = new Array(bins).fill(0);
  const binN = new Array(bins).fill(0);
  for (const [p, a] of pairs) {
    const idx = Math.min(bins - 1, Math.floor(p * bins));
    binPred[idx] += p;
    binAct[idx] += a;
    binN[idx] += 1;
  }
  let ece = 0;
  for (let i = 0; i < bins; i++) {
    if (binN[i] === 0) continue;
    ece += (binN[i] / pairs.length) * Math.abs(binPred[i] / binN[i] - binAct[i] / binN[i]);
  }
  return ece;
}

/**
 * Prequential fidelity: for each held-out attempt k, fit the twin on attempts
 * 1..k-1 and score its predictions against attempt k's real behavior. Returns a
 * structured report; sparse data yields INSUFFICIENT_EVIDENCE (which gates policy
 * search). No cosmetic accuracy scalar.
 */
export function evaluateFidelity(
  learnerId: LearnerId,
  orderedAttempts: readonly AttemptFeatures[],
  fidelityConfig: FidelityConfig = DEFAULT_FIDELITY_CONFIG,
  twinConfig: TwinConfig = DEFAULT_TWIN_CONFIG,
): FidelityReport {
  const z = normalQuantile(1 - (1 - fidelityConfig.intervalMass) / 2);

  const calPairs: [number, number][] = [];
  let brierSum = 0;
  let answeredPredicted = 0;
  let logTimeErrSum = 0;
  let timePredicted = 0;
  let coverageHits = 0;
  let completionErrSum = 0;
  let revisitErrSum = 0;
  let folds = 0;
  const contexts = new Set<string>();

  for (let k = 1; k < orderedAttempts.length; k++) {
    const train = orderedAttempts.slice(0, k);
    const test = orderedAttempts[k]!;
    const trainAnswered = train.reduce((s, a) => s + a.answeredCount, 0);
    if (trainAnswered === 0) continue;

    const twin = fitTwin(learnerId, train, twinConfig);
    folds += 1;

    for (const q of test.questionFeatures) {
      if (q.answered) {
        const p = classCorrectness(twin, q.questionClass);
        const actual = q.correct ? 1 : 0;
        brierSum += (p - actual) ** 2;
        calPairs.push([p, actual]);
        answeredPredicted += 1;
        contexts.add(q.questionClass);
      }
      if (q.engaged && q.logActiveMs !== undefined) {
        const te = classTime(twin, q.questionClass);
        logTimeErrSum += Math.abs(q.logActiveMs - te.logMean);
        timePredicted += 1;
        if (
          q.logActiveMs >= te.logMean - z * te.logSd &&
          q.logActiveMs <= te.logMean + z * te.logSd
        ) {
          coverageHits += 1;
        }
      }
    }

    const predictedCompletion = train.reduce((s, a) => s + a.completionRate, 0) / train.length;
    completionErrSum += Math.abs(predictedCompletion - test.completionRate);

    const testEngaged = test.questionFeatures.filter((q) => q.engaged);
    const actualRevisit =
      testEngaged.length > 0
        ? testEngaged.filter((q) => q.revisited).length / testEngaged.length
        : 0;
    revisitErrSum += Math.abs(twin.revisitRate.mean - actualRevisit);
  }

  const metrics: FidelityMetrics = {
    answeredPredicted,
    ...(answeredPredicted > 0 ? { brier: brierSum / answeredPredicted } : {}),
    ...(answeredPredicted > 0
      ? { calibrationError: expectedCalibrationError(calPairs, fidelityConfig.calibrationBins) }
      : {}),
    ...(timePredicted > 0 ? { logTimeMae: logTimeErrSum / timePredicted, timePredicted } : {}),
    ...(timePredicted > 0 ? { timeIntervalCoverage: coverageHits / timePredicted } : {}),
    ...(folds > 0 ? { completionAbsError: completionErrSum / folds } : {}),
    ...(folds > 0 ? { revisitRateAbsError: revisitErrSum / folds } : {}),
  };

  const reasonCodes: string[] = [];
  const unsupportedDimensions: UnsupportedDimension[] = [];
  let status: FidelityStatus;

  if (folds === 0 || answeredPredicted < fidelityConfig.minPredictions) {
    status = 'INSUFFICIENT_EVIDENCE';
    reasonCodes.push(
      folds === 0
        ? 'need at least two attempts for prequential evaluation'
        : `need ≥${fidelityConfig.minPredictions} held-out answered predictions (have ${answeredPredicted})`,
    );
  } else {
    const brier = metrics.brier ?? 1;
    const ece = metrics.calibrationError ?? 1;
    if (brier <= fidelityConfig.brierAdequateMax && ece <= fidelityConfig.eceAdequateMax) {
      status = 'FIT_ADEQUATE';
      reasonCodes.push('predictive correctness within configured Brier/calibration bounds');
    } else {
      status = 'FIT_POOR';
      if (brier > fidelityConfig.brierAdequateMax)
        reasonCodes.push(`Brier ${brier.toFixed(3)} exceeds ${fidelityConfig.brierAdequateMax}`);
      if (ece > fidelityConfig.eceAdequateMax)
        reasonCodes.push(
          `calibration error ${ece.toFixed(3)} exceeds ${fidelityConfig.eceAdequateMax}`,
        );
    }
  }
  if (timePredicted === 0) {
    unsupportedDimensions.push({
      dimension: 'responseTime',
      reason: 'no held-out timed observations',
    });
  }

  const withoutDigest = {
    learnerId,
    engineVersion: ENGINE_VERSION,
    attemptCount: orderedAttempts.length,
    foldCount: folds,
    contextsCovered: [...contexts].sort(),
    metrics,
    status,
    reasonCodes,
    unsupportedDimensions,
    intervalMass: fidelityConfig.intervalMass,
  } satisfies Omit<FidelityReport, 'fidelityDigest'>;

  return { ...withoutDigest, fidelityDigest: digest(withoutDigest) };
}

/** Policy search is unlocked only when fidelity is adequate. */
export function policySearchGate(report: FidelityReport): { allowed: boolean; reason: string } {
  if (report.status === 'FIT_ADEQUATE') {
    return { allowed: true, reason: 'fidelity adequate' };
  }
  return {
    allowed: false,
    reason:
      report.status === 'INSUFFICIENT_EVIDENCE'
        ? 'COLLECT_MORE_EVIDENCE: ' + (report.reasonCodes[0] ?? 'insufficient evidence')
        : 'fit inadequate: ' + (report.reasonCodes[0] ?? 'poor fit'),
  };
}
