import type { TwinSnapshot } from '@shadowsat/contracts';
import type { Rng } from '../rng/rng.js';
import { betaQuantile } from '../twin/stats.js';

/** Per-class behavioral parameters sampled for one posterior world. */
export interface WorldParams {
  /** Predictive P(correct) drawn from the class posterior. */
  readonly pCorrect: number;
  /** Person-level ln(activeMs) mean drawn from the posterior. */
  readonly logMean: number;
  /** Within-person ln-time SD (aleatoric). */
  readonly logSd: number;
  /** P(stall) drawn from the global stall posterior. */
  readonly pStall: number;
}

export interface World {
  get(questionClass: string): WorldParams;
}

/** Inverse-CDF Beta sample (deterministic given the rng). */
function betaSample(alpha: number, beta: number, rng: Rng): number {
  return betaQuantile(rng.nextFloat(), alpha, beta);
}

/**
 * Sample one plausible behavioral world from the twin's posterior. Epistemic
 * uncertainty (what the learner's true rates are) is drawn here; aleatoric
 * variation (this attempt's outcomes) is drawn per-question in the simulator.
 */
export function sampleWorld(twin: TwinSnapshot, rng: Rng): World {
  const globalP = betaSample(twin.globalCorrectness.alpha, twin.globalCorrectness.beta, rng);
  const gTime = twin.globalResponseTime;
  const gSe = gTime.logSd / Math.sqrt(Math.max(gTime.n, 1));
  const globalLogMean = rng.normal(gTime.logMean, gSe);
  const globalStall = betaSample(twin.globalStall.alpha, twin.globalStall.beta, rng);
  const globalParams: WorldParams = {
    pCorrect: globalP,
    logMean: globalLogMean,
    logSd: Math.max(gTime.logSd, 1e-3),
    pStall: globalStall,
  };

  const pByClass = new Map<string, number>();
  for (const c of twin.correctnessByClass) {
    pByClass.set(c.questionClass, betaSample(c.posterior.alpha, c.posterior.beta, rng));
  }
  const timeByClass = new Map<string, { logMean: number; logSd: number }>();
  for (const t of twin.responseTimeByClass) {
    const se = t.logSd / Math.sqrt(Math.max(t.n, 1));
    timeByClass.set(t.key, { logMean: rng.normal(t.logMean, se), logSd: Math.max(t.logSd, 1e-3) });
  }

  const cache = new Map<string, WorldParams>();
  return {
    get(questionClass: string): WorldParams {
      const cached = cache.get(questionClass);
      if (cached) return cached;
      const p = pByClass.get(questionClass) ?? globalParams.pCorrect;
      const time = timeByClass.get(questionClass);
      const params: WorldParams = {
        pCorrect: p,
        logMean: time?.logMean ?? globalParams.logMean,
        logSd: time?.logSd ?? globalParams.logSd,
        pStall: globalParams.pStall,
      };
      cache.set(questionClass, params);
      return params;
    },
  };
}
