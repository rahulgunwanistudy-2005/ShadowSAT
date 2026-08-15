import { describe, it, expect } from 'vitest';
import {
  betaQuantile,
  logGamma,
  meanVar,
  normalQuantile,
  regularizedIncompleteBeta,
} from './stats.js';

describe('regularizedIncompleteBeta', () => {
  it('reduces to x for Beta(1,1)', () => {
    expect(regularizedIncompleteBeta(0.5, 1, 1)).toBeCloseTo(0.5, 6);
    expect(regularizedIncompleteBeta(0.25, 1, 1)).toBeCloseTo(0.25, 6);
  });
  it('is 0.5 at the symmetric midpoint of Beta(2,2)', () => {
    expect(regularizedIncompleteBeta(0.5, 2, 2)).toBeCloseTo(0.5, 6);
  });
  it('respects the reflection identity I_x(a,b)+I_{1-x}(b,a)=1', () => {
    const a = regularizedIncompleteBeta(0.3, 2, 5);
    const b = regularizedIncompleteBeta(0.7, 5, 2);
    expect(a + b).toBeCloseTo(1, 6);
  });
  it('is monotonic increasing in x', () => {
    let prev = -1;
    for (let x = 0; x <= 1.0001; x += 0.1) {
      const v = regularizedIncompleteBeta(Math.min(x, 1), 3, 4);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('betaQuantile', () => {
  it('inverts the CDF', () => {
    for (const [p, a, b] of [
      [0.5, 1, 1],
      [0.8, 3, 5],
      [0.05, 2, 8],
      [0.975, 4, 4],
    ] as const) {
      const q = betaQuantile(p, a, b);
      expect(regularizedIncompleteBeta(q, a, b)).toBeCloseTo(p, 4);
    }
  });
  it('is 0.975 for Beta(1,1) at p=0.975', () => {
    expect(betaQuantile(0.975, 1, 1)).toBeCloseTo(0.975, 4);
  });
});

describe('logGamma', () => {
  it('matches known values', () => {
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 6); // Γ(5)=4!
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 6);
    expect(logGamma(1)).toBeCloseTo(0, 6);
  });
});

describe('normalQuantile', () => {
  it('matches standard-normal reference points', () => {
    expect(normalQuantile(0.5)).toBeCloseTo(0, 6);
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 4);
    expect(normalQuantile(0.025)).toBeCloseTo(-1.959964, 4);
  });
});

describe('meanVar', () => {
  it('computes sample mean and variance', () => {
    const mv = meanVar([2, 4, 6]);
    expect(mv.mean).toBe(4);
    expect(mv.variance).toBe(4); // sample variance of {2,4,6}
    expect(meanVar([]).n).toBe(0);
    expect(meanVar([7]).variance).toBe(0);
  });
});
