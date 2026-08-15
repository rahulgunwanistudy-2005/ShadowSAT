import { describe, it, expect } from 'vitest';
import { Rng, rngFromSeed } from './rng.js';

describe('Rng', () => {
  it('is fully reproducible for a given seed', () => {
    const a = rngFromSeed('seed-1');
    const b = rngFromSeed('seed-1');
    const seqA = Array.from({ length: 20 }, () => a.nextUint32());
    const seqB = Array.from({ length: 20 }, () => b.nextUint32());
    expect(seqA).toEqual(seqB);
  });

  it('produces different streams for different seeds', () => {
    const a = Array.from({ length: 10 }, () => rngFromSeed('seed-1').nextUint32());
    const b = Array.from({ length: 10 }, () => rngFromSeed('seed-2').nextUint32());
    expect(a).not.toEqual(b);
  });

  it('forks into independent but reproducible child streams', () => {
    const parent1 = rngFromSeed('root');
    const parent2 = rngFromSeed('root');
    const c1 = parent1.fork('world-0');
    const c2 = parent2.fork('world-0');
    expect(Array.from({ length: 10 }, () => c1.nextUint32())).toEqual(
      Array.from({ length: 10 }, () => c2.nextUint32()),
    );
    const other = rngFromSeed('root').fork('world-1');
    expect(c1.nextUint32()).not.toBe(other.nextUint32());
  });

  it('nextFloat stays in [0, 1)', () => {
    const r = rngFromSeed('floats');
    for (let i = 0; i < 10_000; i++) {
      const x = r.nextFloat();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('nextIntBelow covers the range without bias blowups', () => {
    const r = rngFromSeed('ints');
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 60_000; i++) counts[r.nextIntBelow(6)]! += 1;
    for (const c of counts) expect(c).toBeGreaterThan(8_000); // ~10k each
    expect(() => r.nextIntBelow(0)).toThrow();
  });

  it('bernoulli respects extreme probabilities', () => {
    const r = rngFromSeed('bern');
    expect(r.bernoulli(0)).toBe(false);
    expect(r.bernoulli(1)).toBe(true);
  });

  it('normal is reproducible and roughly centered', () => {
    const r = rngFromSeed('normal');
    let sum = 0;
    const n = 50_000;
    for (let i = 0; i < n; i++) sum += r.normal(0, 1);
    expect(Math.abs(sum / n)).toBeLessThan(0.05);
    expect(rngFromSeed('x').normal()).toBe(rngFromSeed('x').normal());
  });

  it('pick throws on empty and is reproducible', () => {
    expect(() => rngFromSeed('p').pick([])).toThrow();
    expect(Rng.fromSeed('p').pick([1, 2, 3, 4, 5])).toBe(Rng.fromSeed('p').pick([1, 2, 3, 4, 5]));
  });
});
