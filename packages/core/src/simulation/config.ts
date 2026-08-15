/**
 * Simulation configuration — documented behavioral mechanics for the timed-module
 * state machine. Content-addressed into every SimBatch and receipt. Not scientific
 * truth; sensitivity-tested in later phases.
 */
export interface SimConfig {
  /** A stall multiplies natural solve time by this factor. */
  readonly stallExtraFactor: number;
  readonly guessProbMcq: number;
  readonly guessProbGridIn: number;
  /** Rushed (time-capped) answer accuracy = pCorrect × this, floored at guess prob. */
  readonly rushAccuracyFactor: number;
  /** Review-pass answer accuracy = pCorrect × this, floored at guess prob. */
  readonly reviewAccuracyFactor: number;
  /** Seconds to answer one item during the review pass. */
  readonly perReviewSec: number;
  /** Seconds to guess one item during endgame. */
  readonly endgamePerItemSec: number;
  /** Reserve-review seconds are capped at this fraction of the total budget. */
  readonly maxReserveFraction: number;
}

export const DEFAULT_SIM_CONFIG: SimConfig = {
  stallExtraFactor: 1.8,
  guessProbMcq: 0.25,
  guessProbGridIn: 0.02,
  rushAccuracyFactor: 0.55,
  reviewAccuracyFactor: 0.85,
  perReviewSec: 20,
  endgamePerItemSec: 4,
  maxReserveFraction: 0.4,
};
