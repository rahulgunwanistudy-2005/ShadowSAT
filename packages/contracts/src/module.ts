import type { QuestionId, Sha256Hex } from './brand.js';
import type { Section, Difficulty, QuestionKind } from './content.js';

/** One question slot in a timed module (content-derived, immutable). */
export interface ModuleSlot {
  readonly questionId: QuestionId;
  readonly questionClass: string;
  readonly section: Section;
  readonly difficulty: Difficulty;
  readonly kind: QuestionKind;
  /** Upper estimated-time band (seconds) for this item. */
  readonly estimatedTimeMaxSec: number;
  readonly toolEligible: boolean;
}

/** A timed module: an ordered set of slots under a total time budget. */
export interface ModuleBlueprint {
  readonly moduleId: string;
  readonly totalTimeSec: number;
  readonly slots: readonly ModuleSlot[];
  readonly blueprintDigest: Sha256Hex;
}
