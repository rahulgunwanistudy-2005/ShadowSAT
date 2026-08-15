import { SCHEMA_VERSION } from '@shadowsat/contracts';
import type { KvDriver } from './kv/driver.js';

const META_SCHEMA_KEY = 'meta:schemaVersion';

export interface Migration {
  /** Target schema version this migration produces. */
  readonly to: number;
  up(kv: KvDriver): Promise<void>;
}

/** Ordered migrations to reach the current schema. Empty at v1. */
export const BUILTIN_MIGRATIONS: readonly Migration[] = [];

/**
 * Bring storage up to `target` schema version, applying ordered migrations. A
 * fresh store is stamped directly. A store newer than the code is rejected (never
 * silently downgrade). Returns the resulting version.
 */
export async function runMigrations(
  kv: KvDriver,
  migrations: readonly Migration[] = BUILTIN_MIGRATIONS,
  target: number = SCHEMA_VERSION,
): Promise<number> {
  const raw = await kv.get(META_SCHEMA_KEY);
  let current = raw === undefined ? 0 : Number(raw);
  if (!Number.isInteger(current) || current < 0) {
    throw new Error(`Corrupt schema version marker: ${String(raw)}`);
  }
  if (current > target) {
    throw new Error(
      `Stored schema v${current} is newer than engine v${target}; refusing to downgrade`,
    );
  }
  if (current === 0) {
    await kv.set(META_SCHEMA_KEY, String(target));
    return target;
  }
  for (const m of [...migrations].filter((m) => m.to > current).sort((a, b) => a.to - b.to)) {
    await m.up(kv);
    await kv.set(META_SCHEMA_KEY, String(m.to));
    current = m.to;
  }
  if (current !== target) await kv.set(META_SCHEMA_KEY, String(target));
  return target;
}

export async function readSchemaVersion(kv: KvDriver): Promise<number> {
  const raw = await kv.get(META_SCHEMA_KEY);
  return raw === undefined ? 0 : Number(raw);
}
