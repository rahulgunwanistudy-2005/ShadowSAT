import { asSha256Hex, type Sha256Hex } from '@shadowsat/contracts';
import { canonicalize } from './canonical.js';
import { sha256Hex } from '../hash/sha256.js';

/**
 * Content address of any JSON-able value: SHA-256 of its canonical serialization.
 * Deterministic across Node and browser. This is THE digest primitive — every
 * artifact hash, receipt hash, and evidence digest routes through here.
 */
export function digest(value: unknown): Sha256Hex {
  return asSha256Hex(sha256Hex(canonicalize(value)));
}
