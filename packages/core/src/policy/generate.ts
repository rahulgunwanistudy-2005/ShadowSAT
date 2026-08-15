import type { ModuleBlueprint, Policy, PolicyRule, TwinSnapshot } from '@shadowsat/contracts';
import { definePolicy, NATURAL_POLICY } from './policy.js';
import { validatePolicy } from './validate.js';

/** Documented knobs for candidate generation. Finite, interpretable, deterministic. */
export interface CandidateConfig {
  readonly reserveSecOptions: readonly number[];
  readonly endgameSecOptions: readonly number[];
  /** Global cap = perItemBudget × factor. */
  readonly capFactors: readonly number[];
  /** A class is "slow" if its median time > perItemBudget × slowFactor. */
  readonly slowFactor: number;
  readonly maxSlowClasses: number;
  readonly maxCandidates: number;
}

export const DEFAULT_CANDIDATE_CONFIG: CandidateConfig = {
  reserveSecOptions: [30, 60, 90],
  endgameSecOptions: [30, 45],
  capFactors: [1.0, 1.5],
  slowFactor: 1.25,
  maxSlowClasses: 2,
  maxCandidates: 20,
};

/**
 * Generate a finite set of interpretable, deployable candidate policies tailored
 * to the learner's twin and the module. Every candidate is validated against the
 * blueprint (undeployable ones are dropped) and de-duplicated by content address.
 * Always includes the natural (current) policy.
 */
export function generateCandidates(
  twin: TwinSnapshot,
  blueprint: ModuleBlueprint,
  config: CandidateConfig = DEFAULT_CANDIDATE_CONFIG,
): Policy[] {
  const total = blueprint.totalTimeSec;
  const n = Math.max(blueprint.slots.length, 1);
  const perItem = total / n;
  const classesInModule = new Set(blueprint.slots.map((s) => s.questionClass));
  const eligibleClasses = new Set(
    blueprint.slots.filter((s) => s.toolEligible).map((s) => s.questionClass),
  );

  const proposals: { name: string; rules: PolicyRule[] }[] = [];

  // Reserve-review budgets.
  for (const r of config.reserveSecOptions) {
    proposals.push({
      name: `Reserve ${r}s for review`,
      rules: [{ kind: 'reserve-review', seconds: r }],
    });
  }
  // Endgame guessing.
  for (const e of config.endgameSecOptions) {
    if (e < total)
      proposals.push({
        name: `Endgame guess under ${e}s`,
        rules: [{ kind: 'endgame-guess', whenRemainingSec: e }],
      });
  }
  // Global time-caps.
  for (const f of config.capFactors) {
    const capSec = Math.round(perItem * f);
    proposals.push({
      name: `Cap ${capSec}s then guess`,
      rules: [{ kind: 'time-cap', capSec, onCap: 'guess' }],
    });
  }

  // Slow classes from the twin (only those present in the module).
  const slowClasses = twin.responseTimeByClass
    .filter((t) => classesInModule.has(t.key) && t.medianMs / 1000 > perItem * config.slowFactor)
    .sort((a, b) => b.medianMs - a.medianMs)
    .slice(0, config.maxSlowClasses)
    .map((t) => t.key);

  for (const cls of slowClasses) {
    const capSec = Math.round(perItem);
    proposals.push({
      name: `Flag & move on for ${cls} after ${capSec}s`,
      rules: [{ kind: 'time-cap', questionClass: cls, capSec, onCap: 'skip-flag' }],
    });
    // Two-pass: skip-flag slow class + reserve a review budget.
    proposals.push({
      name: `Two-pass: defer ${cls}, review last`,
      rules: [
        { kind: 'time-cap', questionClass: cls, capSec, onCap: 'skip-flag' },
        { kind: 'reserve-review', seconds: config.reserveSecOptions[0] ?? 30 },
      ],
    });
  }

  // Tool-first where the tool-use association is positive AND the module supports it.
  if (twin.toolUseAssociation && twin.toolUseAssociation.deltaMean > 0) {
    for (const cls of eligibleClasses) {
      proposals.push({
        name: `Use the tool first on ${cls}`,
        rules: [{ kind: 'tool-first', questionClass: cls }],
      });
    }
  }

  // Endgame + reserve combo (a common robust pairing).
  proposals.push({
    name: 'Reserve 60s + endgame guard',
    rules: [
      { kind: 'reserve-review', seconds: 60 },
      { kind: 'endgame-guess', whenRemainingSec: 30 },
    ],
  });

  const out: Policy[] = [NATURAL_POLICY];
  const seen = new Set<string>([NATURAL_POLICY.policyDigest]);
  for (const p of proposals) {
    if (out.length >= config.maxCandidates) break;
    const policy = definePolicy(p.name, p.rules);
    if (seen.has(policy.policyDigest)) continue;
    if (validatePolicy(policy, blueprint).length > 0) continue;
    seen.add(policy.policyDigest);
    out.push(policy);
  }
  return out;
}
