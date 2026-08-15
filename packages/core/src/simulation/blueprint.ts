import type { ModuleBlueprint, ModuleSlot } from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';

/** Construct a content-addressed module blueprint. */
export function defineBlueprint(
  moduleId: string,
  slots: readonly ModuleSlot[],
  totalTimeSec: number,
): ModuleBlueprint {
  const blueprintDigest = digest({ moduleId, totalTimeSec, slots });
  return { moduleId, totalTimeSec, slots, blueprintDigest };
}
