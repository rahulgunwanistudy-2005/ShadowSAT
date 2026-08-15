/**
 * Canonical serialization. Two structurally-equal values must always produce the
 * exact same string (and therefore the same SHA-256), regardless of key insertion
 * order. This is the substrate for every content-addressed digest in the engine.
 *
 * Rules:
 *  - Object keys are emitted in ascending code-unit order, recursively.
 *  - Keys whose value is `undefined` are omitted (matching JSON.stringify).
 *  - `undefined` inside an array serializes as `null` (matching JSON.stringify).
 *  - Non-finite numbers (NaN, +/-Infinity) throw — they have no faithful JSON form
 *    and silently becoming `null` would corrupt a digest.
 *  - `bigint` throws (not representable). `-0` normalizes to `0`.
 *  - Values exposing `toJSON()` are converted first, as JSON.stringify does.
 */

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue | undefined };

export function canonicalize(value: unknown): string {
  const out: string[] = [];
  writeValue(value, out);
  return out.join('');
}

function writeValue(value: unknown, out: string[]): void {
  if (value === null) {
    out.push('null');
    return;
  }

  // Honor toJSON (e.g. Date) before type-dispatch, mirroring JSON.stringify.
  if (typeof value === 'object' && value !== null && 'toJSON' in value) {
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') {
      writeValue((toJSON as (this: unknown) => unknown).call(value), out);
      return;
    }
  }

  switch (typeof value) {
    case 'boolean':
      out.push(value ? 'true' : 'false');
      return;
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError(
          `canonicalize: non-finite number is not serializable (${String(value)})`,
        );
      }
      // JSON.stringify yields shortest round-trippable form; normalizes -0 to "0".
      out.push(JSON.stringify(value));
      return;
    case 'string':
      out.push(JSON.stringify(value));
      return;
    case 'bigint':
      throw new TypeError('canonicalize: bigint is not serializable');
    case 'undefined':
      // Only reachable via array element handling below; top-level undefined is invalid.
      throw new TypeError('canonicalize: undefined is not a serializable top-level value');
    case 'function':
    case 'symbol':
      throw new TypeError(`canonicalize: ${typeof value} is not serializable`);
  }

  if (Array.isArray(value)) {
    out.push('[');
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out.push(',');
      const el = value[i];
      if (el === undefined) out.push('null');
      else writeValue(el, out);
    }
    out.push(']');
    return;
  }

  // Plain object.
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  out.push('{');
  let first = true;
  for (const key of keys) {
    const v = obj[key];
    if (v === undefined) continue; // omit undefined-valued keys, like JSON
    if (!first) out.push(',');
    first = false;
    out.push(JSON.stringify(key), ':');
    writeValue(v, out);
  }
  out.push('}');
}
