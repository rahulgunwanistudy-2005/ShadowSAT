/**
 * Version model. Every persisted artifact and every receipt records these so a
 * skeptical reviewer can tell which code produced which digest.
 *
 * - ENGINE_VERSION: bump when engine semantics (fit/sim/optimizer/receipt) change
 *   in a way that could alter outputs for the same input.
 * - SCHEMA_VERSION: bump when the persisted event/artifact wire shape changes;
 *   drives migrations in packages/persistence.
 */
export const ENGINE_VERSION = '0.0.0' as const;
export const SCHEMA_VERSION = 1 as const;

export type EvidenceClass = 'observed-user-telemetry' | 'synthetic-engineering-evaluation';

/**
 * Every artifact carries its evidence class. The production/eval firewall forbids
 * merging the two. Production fit paths must reject synthetic-classed inputs.
 */
export const EVIDENCE_CLASS = {
  observed: 'observed-user-telemetry',
  synthetic: 'synthetic-engineering-evaluation',
} as const satisfies Record<string, EvidenceClass>;
