/** Fidelity thresholds — documented engineering choices, sensitivity-tested later. */
export interface FidelityConfig {
  readonly intervalMass: number;
  /** Minimum answered predictions before a non-abstaining status is possible. */
  readonly minPredictions: number;
  readonly calibrationBins: number;
  /** Brier at/under this (with adequate calibration) → FIT_ADEQUATE. */
  readonly brierAdequateMax: number;
  readonly eceAdequateMax: number;
}

export const DEFAULT_FIDELITY_CONFIG: FidelityConfig = {
  intervalMass: 0.9,
  minPredictions: 12,
  calibrationBins: 5,
  brierAdequateMax: 0.28,
  eceAdequateMax: 0.2,
};
