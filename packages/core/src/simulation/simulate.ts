import type {
  ModuleBlueprint,
  ModuleSlot,
  Policy,
  PolicyRule,
  SimBatch,
  SimResult,
  TwinSnapshot,
} from '@shadowsat/contracts';
import { Rng } from '../rng/rng.js';
import { digest } from '../canonical/digest.js';
import { DEFAULT_SIM_CONFIG, type SimConfig } from './config.js';
import { sampleWorld, type World } from './world.js';

interface CompiledPolicy {
  reserveSec: number;
  endgameThresholdSec: number;
  timeCapFor: (slot: ModuleSlot) => { capSec: number; onCap: 'guess' | 'skip-flag' } | undefined;
  toolFirst: Set<string>;
}

function compilePolicy(policy: Policy, totalTimeSec: number, cfg: SimConfig): CompiledPolicy {
  let reserveSec = 0;
  let endgameThresholdSec = 0;
  const classCaps = new Map<string, { capSec: number; onCap: 'guess' | 'skip-flag' }>();
  let globalCap: { capSec: number; onCap: 'guess' | 'skip-flag' } | undefined;
  const toolFirst = new Set<string>();

  for (const rule of policy.rules) {
    applyRule(rule);
  }
  function applyRule(rule: PolicyRule): void {
    switch (rule.kind) {
      case 'reserve-review':
        reserveSec += rule.seconds;
        break;
      case 'endgame-guess':
        endgameThresholdSec = Math.max(endgameThresholdSec, rule.whenRemainingSec);
        break;
      case 'time-cap':
        if (rule.questionClass === undefined)
          globalCap = { capSec: rule.capSec, onCap: rule.onCap };
        else classCaps.set(rule.questionClass, { capSec: rule.capSec, onCap: rule.onCap });
        break;
      case 'tool-first':
        toolFirst.add(rule.questionClass);
        break;
    }
  }

  return {
    reserveSec: Math.min(reserveSec, totalTimeSec * cfg.maxReserveFraction),
    endgameThresholdSec,
    timeCapFor: (slot) => classCaps.get(slot.questionClass) ?? globalCap,
    toolFirst,
  };
}

function guessProb(slot: ModuleSlot, cfg: SimConfig): number {
  return slot.kind === 'mcq' ? cfg.guessProbMcq : cfg.guessProbGridIn;
}

/**
 * Deterministic timed-module state machine for one policy in one world. Models
 * natural solve time, stalls, policy time-caps, a review pass over unanswered
 * items, and endgame guessing under low time. Pure given (blueprint, policy,
 * world, rng).
 */
export function simulateModule(
  blueprint: ModuleBlueprint,
  policy: Policy,
  world: World,
  rng: Rng,
  cfg: SimConfig = DEFAULT_SIM_CONFIG,
): Omit<SimResult, 'seed'> {
  const total = blueprint.totalTimeSec;
  const compiled = compilePolicy(policy, total, cfg);
  const mainBudget = total - compiled.reserveSec;

  const answered = new Array(blueprint.slots.length).fill(false);
  const correct = new Array(blueprint.slots.length).fill(false);
  let spent = 0;
  let stalls = 0;
  let reviewed = 0;
  let toolUses = 0;

  // First pass.
  for (let i = 0; i < blueprint.slots.length; i++) {
    const slot = blueprint.slots[i]!;
    const remainingTotal = total - spent;
    if (remainingTotal <= 0) break;
    if (compiled.endgameThresholdSec > 0 && remainingTotal <= compiled.endgameThresholdSec) break;

    const remainingMain = mainBudget - spent;
    if (remainingMain <= 0) break;

    const wp = world.get(slot.questionClass);
    let tSec = Math.exp(rng.normal(wp.logMean, wp.logSd)) / 1000;
    if (rng.bernoulli(wp.pStall)) {
      tSec *= cfg.stallExtraFactor;
      stalls += 1;
    }
    if (compiled.toolFirst.has(slot.questionClass) && slot.toolEligible) toolUses += 1;

    const cap = compiled.timeCapFor(slot);
    const capSec = cap?.capSec ?? Infinity;

    if (tSec <= capSec && tSec <= remainingMain) {
      spent += tSec;
      answered[i] = true;
      correct[i] = rng.bernoulli(wp.pCorrect);
    } else if (capSec < tSec && capSec <= remainingMain) {
      spent += capSec;
      if (cap!.onCap === 'guess') {
        answered[i] = true;
        correct[i] = rng.bernoulli(
          Math.max(wp.pCorrect * cfg.rushAccuracyFactor, guessProb(slot, cfg)),
        );
      }
      // skip-flag: leave unanswered for the review pass.
    } else {
      // Ran out of main budget mid-question.
      spent += remainingMain;
      break;
    }
  }

  // Review + endgame pass over unanswered items.
  for (let i = 0; i < blueprint.slots.length; i++) {
    if (answered[i]) continue;
    const slot = blueprint.slots[i]!;
    const remaining = total - spent;
    if (remaining <= 0) break;
    const wp = world.get(slot.questionClass);
    const endgame = compiled.endgameThresholdSec > 0 && remaining <= compiled.endgameThresholdSec;

    if (endgame) {
      if (remaining < cfg.endgamePerItemSec) break;
      spent += cfg.endgamePerItemSec;
      answered[i] = true;
      correct[i] = rng.bernoulli(guessProb(slot, cfg));
      reviewed += 1;
    } else if (remaining >= cfg.perReviewSec) {
      spent += cfg.perReviewSec;
      answered[i] = true;
      correct[i] = rng.bernoulli(
        Math.max(wp.pCorrect * cfg.reviewAccuracyFactor, guessProb(slot, cfg)),
      );
      reviewed += 1;
    } else {
      break;
    }
  }

  const answeredCount = answered.filter(Boolean).length;
  const correctCount = correct.filter(Boolean).length;
  return {
    correct: correctCount,
    answered: answeredCount,
    unanswered: blueprint.slots.length - answeredCount,
    timeReserveSec: Math.max(0, total - spent),
    stalls,
    reviewed,
    toolUses,
  };
}

export interface SimulationRequest {
  readonly worlds: number;
  readonly seedBase: string;
}

/**
 * Run `worlds` seeded counterfactual simulations of a policy against a twin. The
 * executed count always equals results.length (no simulation theater), and each
 * world's seed is recorded for replay.
 */
export function runSimulations(
  twin: TwinSnapshot,
  blueprint: ModuleBlueprint,
  policy: Policy,
  request: SimulationRequest,
  cfg: SimConfig = DEFAULT_SIM_CONFIG,
): SimBatch {
  if (!Number.isInteger(request.worlds) || request.worlds <= 0) {
    throw new RangeError(`runSimulations: worlds must be a positive integer (${request.worlds})`);
  }
  const results: SimResult[] = [];
  for (let i = 0; i < request.worlds; i++) {
    const seed = `${request.seedBase}/w/${i}`;
    const worldRng = Rng.fromSeed(seed);
    const world = sampleWorld(twin, worldRng);
    const simRng = worldRng.fork('sim');
    const res = simulateModule(blueprint, policy, world, simRng, cfg);
    results.push({ ...res, seed });
  }
  return {
    policyId: policy.policyId,
    blueprintDigest: blueprint.blueprintDigest,
    twinDigest: twin.twinDigest,
    simConfigDigest: digest(cfg),
    seedBase: request.seedBase,
    worlds: request.worlds,
    results,
  };
}
