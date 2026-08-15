/**
 * Twin fitting configuration. Priors are mild and documented; shrinkage strengths
 * and evidence thresholds are explicit engineering choices (not scientific truth)
 * and are content-addressed into the twin digest. Sensitivity to these is tested
 * in later phases.
 */
export interface TwinConfig {
  /** 90% credible/confidence intervals by default. */
  readonly intervalMass: number;
  /** Mild global correctness prior Beta(a,b). */
  readonly correctnessPriorAlpha: number;
  readonly correctnessPriorBeta: number;
  /** Pseudo-observations pulling each class toward the learner's global rate. */
  readonly correctnessShrink: number;
  /** Global stall prior Beta(a,b) — stalls are the rarer outcome. */
  readonly stallPriorAlpha: number;
  readonly stallPriorBeta: number;
  /** Review (flag/revisit) prior Beta(a,b). */
  readonly reviewPriorAlpha: number;
  readonly reviewPriorBeta: number;
  /** Response-time pooling strength (class → section → global fallback). */
  readonly timeShrinkKappa: number;
  readonly minClassTimeN: number;
  readonly minSectionTimeN: number;
  readonly minGlobalTimeN: number;
  /** Floor on ln-time SD so intervals never collapse on tiny samples. */
  readonly logSdFloor: number;
  /** Min observations per group before an association is reported. */
  readonly minAssociationGroup: number;
  /** Min recorded confidences before calibration is reported. */
  readonly minConfidence: number;
  /** Late-module region and minimum per-side samples; also requires ≥2 attempts. */
  readonly latePositionThreshold: number;
  readonly minLateGroup: number;
  readonly associationShrink: number;
  /** Evidence-level cutpoints on total answered observations. */
  readonly insufficientMax: number;
  readonly exploratoryMax: number;
  readonly moderateMax: number;
}

export const DEFAULT_TWIN_CONFIG: TwinConfig = {
  intervalMass: 0.9,
  correctnessPriorAlpha: 2,
  correctnessPriorBeta: 2,
  correctnessShrink: 6,
  stallPriorAlpha: 1,
  stallPriorBeta: 4,
  reviewPriorAlpha: 1,
  reviewPriorBeta: 1,
  timeShrinkKappa: 5,
  minClassTimeN: 3,
  minSectionTimeN: 5,
  minGlobalTimeN: 3,
  logSdFloor: 0.25,
  minAssociationGroup: 5,
  minConfidence: 8,
  latePositionThreshold: 0.66,
  minLateGroup: 5,
  associationShrink: 2,
  insufficientMax: 8,
  exploratoryMax: 20,
  moderateMax: 45,
};
