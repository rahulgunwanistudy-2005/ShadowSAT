/**
 * Feature-extraction configuration. These are documented, explicit thresholds —
 * not scientific truth. They are content-addressed into every feature set so a
 * reviewer can see exactly which definition produced a stall/pressure flag.
 */
export interface FeatureConfig {
  /**
   * Stall definition: a question is "stalled" when its active time exceeds
   * `stallFactor` × the item's upper estimated-time band. Operationalized behavior,
   * not inferred emotion.
   */
  readonly stallFactor: number;
  /** normalizedPosition ≥ this marks the late-module region. */
  readonly latePressureThreshold: number;
}

export const DEFAULT_FEATURE_CONFIG: FeatureConfig = {
  stallFactor: 1.5,
  latePressureThreshold: 0.66,
};
