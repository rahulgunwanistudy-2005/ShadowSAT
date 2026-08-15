import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { canonicalize } from './canonical.js';
import { digest } from './digest.js';

describe('canonicalize', () => {
  it('is insensitive to object key insertion order', () => {
    const a = canonicalize({ b: 1, a: 2, c: { y: 1, x: 2 } });
    const b = canonicalize({ a: 2, c: { x: 2, y: 1 }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":2,"b":1,"c":{"x":2,"y":1}}');
  });

  it('preserves array order', () => {
    expect(canonicalize([3, 1, 2])).toBe('[3,1,2]');
  });

  it('omits undefined-valued keys but nulls undefined array elements', () => {
    expect(canonicalize({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalize([1, undefined, 3])).toBe('[1,null,3]');
  });

  it('normalizes negative zero', () => {
    expect(canonicalize(-0)).toBe('0');
    expect(canonicalize({ x: -0 })).toBe('{"x":0}');
  });

  it('throws on non-finite numbers rather than emitting null', () => {
    expect(() => canonicalize(NaN)).toThrow();
    expect(() => canonicalize(Infinity)).toThrow();
    expect(() => canonicalize({ x: -Infinity })).toThrow();
  });

  it('throws on bigint', () => {
    expect(() => canonicalize(1n)).toThrow();
  });

  it('escapes strings like JSON', () => {
    expect(canonicalize('a"b\\c\n')).toBe('"a\\"b\\\\c\\n"');
  });

  it('produces a stable digest independent of key order (property)', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.integer()), (obj) => {
        const shuffled = Object.fromEntries(Object.entries(obj).reverse());
        expect(digest(obj)).toBe(digest(shuffled));
      }),
    );
  });
});
