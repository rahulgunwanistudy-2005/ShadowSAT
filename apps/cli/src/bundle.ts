import type { ModuleSlot, PolicyRule, ShadowEvent } from '@shadowsat/contracts';

/**
 * An attempt bundle is the portable unit the CLI operates on: ordered raw event
 * ledgers (real telemetry), the module definition, and run parameters. Canonical
 * forms (blueprint/policy digests) are recomputed on load — never trusted from the
 * file — so a tampered digest cannot survive.
 */
export interface AttemptBundle {
  readonly learnerId: string;
  readonly worlds: number;
  readonly seedBase: string;
  readonly module: {
    readonly moduleId: string;
    readonly totalTimeSec: number;
    readonly slots: readonly ModuleSlot[];
  };
  readonly currentPolicy?: { readonly name: string; readonly rules: readonly PolicyRule[] };
  /** Chronologically ordered event ledgers, one per attempt. */
  readonly ledgers: readonly ShadowEvent[][];
}
