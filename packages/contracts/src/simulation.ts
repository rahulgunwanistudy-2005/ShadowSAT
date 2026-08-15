import type { Sha256Hex } from './brand.js';

/** Outcome of simulating one policy in one sampled posterior world. */
export interface SimResult {
  readonly correct: number;
  readonly answered: number;
  readonly unanswered: number;
  /** Leftover time (seconds) at module end; 0 if time was exhausted. */
  readonly timeReserveSec: number;
  readonly stalls: number;
  readonly reviewed: number;
  readonly toolUses: number;
  /** Seed used for this world (reproducibility provenance). */
  readonly seed: string;
}

/** Provenance of a batch: exactly how many worlds ran and under what seed schedule. */
export interface SimBatch {
  readonly policyId: string;
  readonly blueprintDigest: Sha256Hex;
  readonly twinDigest: Sha256Hex;
  readonly simConfigDigest: Sha256Hex;
  readonly seedBase: string;
  /** Executed world count. MUST equal results.length (no simulation theater). */
  readonly worlds: number;
  readonly results: readonly SimResult[];
}
