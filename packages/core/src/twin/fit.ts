import {
  ENGINE_VERSION,
  EVIDENCE_CLASS,
  type AssociationEstimate,
  type AttemptFeatures,
  type BetaPosterior,
  type CorrectnessEstimate,
  type DimensionEvidence,
  type EvidenceLevel,
  type Interval,
  type LearnerId,
  type QuestionFeature,
  type Sha256Hex,
  type TimeEstimate,
  type TwinSnapshot,
  type UnsupportedDimension,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { DEFAULT_TWIN_CONFIG, type TwinConfig } from './config.js';
import { betaQuantile, meanVar, normalQuantile } from './stats.js';

function betaPosterior(alpha: number, beta: number, mass: number): BetaPosterior {
  const a = Math.max(alpha, 1e-6);
  const b = Math.max(beta, 1e-6);
  const tail = (1 - mass) / 2;
  const interval: Interval = {
    lo: betaQuantile(tail, a, b),
    hi: betaQuantile(1 - tail, a, b),
    mass,
  };
  return { alpha: a, beta: b, mean: a / (a + b), interval };
}

/** Shrink a class rate toward the learner's global rate `pG` with strength `k`. */
function shrunkCorrectness(
  correct: number,
  answered: number,
  pG: number,
  k: number,
  mass: number,
): BetaPosterior {
  return betaPosterior(k * pG + correct, k * (1 - pG) + (answered - correct), mass);
}

function pooledMean(
  classMean: number,
  classN: number,
  fallbackMean: number,
  kappa: number,
): number {
  return (classN * classMean + kappa * fallbackMean) / (classN + kappa);
}

interface TimeSamples {
  readonly all: number[];
  readonly bySection: Map<string, number[]>;
  readonly byClass: Map<string, number[]>;
  readonly sectionOfClass: Map<string, string>;
}

function timeEstimateFor(
  key: string,
  classSamples: number[],
  section: string,
  ts: TimeSamples,
  cfg: TwinConfig,
): TimeEstimate {
  const global = meanVar(ts.all);
  const sectionSamples = ts.bySection.get(section) ?? [];
  const sectionMV = meanVar(sectionSamples);
  const classMV = meanVar(classSamples);

  const fallbackMean = sectionMV.n >= cfg.minSectionTimeN ? sectionMV.mean : global.mean;
  const logMean =
    classMV.n > 0
      ? pooledMean(classMV.mean, classMV.n, fallbackMean, cfg.timeShrinkKappa)
      : fallbackMean;

  const varSource =
    classMV.n >= 2 ? classMV.variance : sectionMV.n >= 2 ? sectionMV.variance : global.variance;
  const logSd = Math.max(Math.sqrt(Math.max(varSource, 0)), cfg.logSdFloor);

  const nEff = classMV.n > 0 ? classMV.n : sectionMV.n > 0 ? sectionMV.n : global.n;
  const source: TimeEstimate['source'] =
    classMV.n >= cfg.minClassTimeN
      ? 'class'
      : sectionMV.n >= cfg.minSectionTimeN
        ? 'section'
        : 'global';

  const z = normalQuantile(1 - (1 - cfg.intervalMass) / 2);
  const se = logSd / Math.sqrt(Math.max(nEff, 1));
  const medianMs = Math.exp(logMean);
  return {
    key,
    n: classMV.n,
    logMean,
    logSd,
    medianMs,
    medianIntervalMs: {
      lo: Math.exp(logMean - z * se),
      hi: Math.exp(logMean + z * se),
      mass: cfg.intervalMass,
    },
    source,
  };
}

function association(
  withGroup: QuestionFeature[],
  withoutGroup: QuestionFeature[],
  pG: number,
  cfg: TwinConfig,
): AssociationEstimate | undefined {
  if (withGroup.length < cfg.minAssociationGroup || withoutGroup.length < cfg.minAssociationGroup) {
    return undefined;
  }
  const cWith = withGroup.filter((f) => f.correct).length;
  const cWithout = withoutGroup.filter((f) => f.correct).length;
  const s = cfg.associationShrink;
  const withCondition = betaPosterior(
    s * pG + cWith,
    s * (1 - pG) + (withGroup.length - cWith),
    cfg.intervalMass,
  );
  const withoutCondition = betaPosterior(
    s * pG + cWithout,
    s * (1 - pG) + (withoutGroup.length - cWithout),
    cfg.intervalMass,
  );
  return {
    withCondition,
    withoutCondition,
    deltaMean: withCondition.mean - withoutCondition.mean,
    nWith: withGroup.length,
    nWithout: withoutGroup.length,
  };
}

function evidenceLevel(totalAnswered: number, cfg: TwinConfig): EvidenceLevel {
  if (totalAnswered === 0) return 'NO_EVIDENCE';
  if (totalAnswered < cfg.insufficientMax) return 'INSUFFICIENT';
  if (totalAnswered < cfg.exploratoryMax) return 'EXPLORATORY';
  if (totalAnswered < cfg.moderateMax) return 'MODERATE';
  return 'HIGH';
}

/**
 * Fit the learner's behavioral twin from their own extracted features. Production
 * inputs must all be observed-user-telemetry; the fit refuses to mix evidence
 * classes (firewall). Every estimate carries its evidence count; unsupported
 * dimensions are declared with a reason rather than fabricated.
 */
export function fitTwin(
  learnerId: LearnerId,
  attempts: readonly AttemptFeatures[],
  config: TwinConfig = DEFAULT_TWIN_CONFIG,
): TwinSnapshot {
  const classes = new Set<string>();
  for (const a of attempts) for (const q of a.questionFeatures) classes.add(q.questionClass);

  const evidenceClasses = new Set(attempts.map((a) => a.evidenceClass));
  if (evidenceClasses.size > 1) {
    throw new Error('fitTwin: refusing to fit across mixed evidence classes (firewall)');
  }
  const evidenceClass = attempts[0]?.evidenceClass ?? EVIDENCE_CLASS.observed;

  const allFeatures: QuestionFeature[] = attempts.flatMap((a) => [...a.questionFeatures]);
  const engaged = allFeatures.filter((f) => f.engaged);
  const answered = allFeatures.filter((f) => f.answered);
  const totalCorrect = answered.filter((f) => f.correct).length;

  // Global correctness.
  const globalCorrectness = betaPosterior(
    config.correctnessPriorAlpha + totalCorrect,
    config.correctnessPriorBeta + (answered.length - totalCorrect),
    config.intervalMass,
  );
  const pG = globalCorrectness.mean;

  // Per-class correctness.
  const correctnessByClass: CorrectnessEstimate[] = [...classes]
    .sort()
    .map((cls) => {
      const clsAnswered = answered.filter((f) => f.questionClass === cls);
      const correct = clsAnswered.filter((f) => f.correct).length;
      return {
        questionClass: cls,
        answered: clsAnswered.length,
        correct,
        posterior: shrunkCorrectness(
          correct,
          clsAnswered.length,
          pG,
          config.correctnessShrink,
          config.intervalMass,
        ),
      };
    })
    .filter((e) => e.answered > 0);

  // Response time.
  const ts: TimeSamples = {
    all: [],
    bySection: new Map(),
    byClass: new Map(),
    sectionOfClass: new Map(),
  };
  const pushSample = (m: Map<string, number[]>, key: string, v: number): void => {
    const arr = m.get(key);
    if (arr) arr.push(v);
    else m.set(key, [v]);
  };
  for (const f of engaged) {
    if (f.logActiveMs === undefined) continue;
    ts.all.push(f.logActiveMs);
    pushSample(ts.bySection, f.section, f.logActiveMs);
    pushSample(ts.byClass, f.questionClass, f.logActiveMs);
    ts.sectionOfClass.set(f.questionClass, f.section);
  }
  const globalResponseTime = timeEstimateFor('__global__', ts.all, '__none__', ts, config);
  const responseTimeByClass: TimeEstimate[] = [...ts.byClass.keys()]
    .sort()
    .map((cls) =>
      timeEstimateFor(
        cls,
        ts.byClass.get(cls)!,
        ts.sectionOfClass.get(cls) ?? '__none__',
        ts,
        config,
      ),
    );

  // Stall (global, over engaged with a stall verdict).
  const stallJudged = engaged.filter((f) => f.stalled !== undefined);
  const stalls = stallJudged.filter((f) => f.stalled === true).length;
  const globalStall = betaPosterior(
    config.stallPriorAlpha + stalls,
    config.stallPriorBeta + (stallJudged.length - stalls),
    config.intervalMass,
  );

  // Review behavior over engaged items.
  const flags = engaged.filter((f) => f.flagged).length;
  const revisits = engaged.filter((f) => f.revisited).length;
  const flagRate = betaPosterior(
    config.reviewPriorAlpha + flags,
    config.reviewPriorBeta + (engaged.length - flags),
    config.intervalMass,
  );
  const revisitRate = betaPosterior(
    config.reviewPriorAlpha + revisits,
    config.reviewPriorBeta + (engaged.length - revisits),
    config.intervalMass,
  );

  // Answer-change association (observational).
  const changed = answered.filter((f) => f.answerChanged);
  const unchanged = answered.filter((f) => !f.answerChanged);
  const answerChangeAssociation = association(changed, unchanged, pG, config);

  // Tool-use association within eligible contexts only.
  const eligible = answered.filter((f) => f.toolEligible);
  const toolUsed = eligible.filter((f) => f.toolUsed);
  const toolUnused = eligible.filter((f) => !f.toolUsed);
  const toolUseAssociation = association(toolUsed, toolUnused, pG, config);

  // Late-module correctness drift (needs ≥2 attempts).
  const late = answered.filter((f) => f.normalizedPosition >= config.latePositionThreshold);
  const early = answered.filter((f) => f.normalizedPosition < config.latePositionThreshold);
  let lateModuleCorrectnessDrift: AssociationEstimate | undefined;
  if (
    attempts.length >= 2 &&
    late.length >= config.minLateGroup &&
    early.length >= config.minLateGroup
  ) {
    lateModuleCorrectnessDrift = association(late, early, pG, config);
  }

  // Confidence calibration.
  const conf = allFeatures.filter((f) => f.confidence !== undefined);
  const confidenceCalibration =
    conf.length >= config.minConfidence
      ? {
          n: conf.length,
          brier:
            conf.reduce((s, f) => s + (f.confidence! - (f.correct ? 1 : 0)) ** 2, 0) / conf.length,
        }
      : undefined;

  const dimensionEvidence: DimensionEvidence = {
    correctness: answered.length,
    responseTime: ts.all.length,
    stall: stallJudged.length,
    review: engaged.length,
    answerChange: changed.length + unchanged.length,
    toolUse: eligible.length,
    lateModule: late.length + early.length,
    confidence: conf.length,
  };

  const supportedDimensions: string[] = [];
  const unsupportedDimensions: UnsupportedDimension[] = [];
  const mark = (dim: string, ok: boolean, reason: string): void => {
    if (ok) supportedDimensions.push(dim);
    else unsupportedDimensions.push({ dimension: dim, reason });
  };
  mark('correctness', answered.length > 0, 'no answered observations yet');
  mark(
    'responseTime',
    ts.all.length >= config.minGlobalTimeN,
    `need ≥${config.minGlobalTimeN} timed observations`,
  );
  mark('stall', stallJudged.length > 0, 'no engaged observations yet');
  mark('review', engaged.length > 0, 'no engaged observations yet');
  mark(
    'answerChange',
    answerChangeAssociation !== undefined,
    `need ≥${config.minAssociationGroup} per group`,
  );
  mark(
    'toolUse',
    toolUseAssociation !== undefined,
    `need ≥${config.minAssociationGroup} eligible per group`,
  );
  mark(
    'lateModule',
    lateModuleCorrectnessDrift !== undefined,
    `need ≥2 attempts and ≥${config.minLateGroup} per side`,
  );
  mark(
    'confidence',
    confidenceCalibration !== undefined,
    `need ≥${config.minConfidence} recorded confidences`,
  );

  const sourceSealedDigests: Sha256Hex[] = attempts.map((a) => a.sealedDigest).sort();

  const withoutDigest = {
    learnerId,
    engineVersion: ENGINE_VERSION,
    evidenceClass,
    attemptCount: attempts.length,
    totalEngaged: engaged.length,
    totalAnswered: answered.length,
    totalCorrect,
    evidenceLevel: evidenceLevel(answered.length, config),
    globalCorrectness,
    correctnessByClass,
    globalResponseTime,
    responseTimeByClass,
    globalStall,
    flagRate,
    revisitRate,
    ...(answerChangeAssociation ? { answerChangeAssociation } : {}),
    ...(toolUseAssociation ? { toolUseAssociation } : {}),
    ...(lateModuleCorrectnessDrift ? { lateModuleCorrectnessDrift } : {}),
    ...(confidenceCalibration ? { confidenceCalibration } : {}),
    supportedDimensions,
    unsupportedDimensions,
    dimensionEvidence,
    sourceSealedDigests,
  } satisfies Omit<TwinSnapshot, 'twinDigest'>;

  return { ...withoutDigest, twinDigest: digest(withoutDigest) };
}
