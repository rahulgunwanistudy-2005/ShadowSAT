import type { ModuleBlueprint, Policy } from '@shadowsat/contracts';

export interface PolicyProblem {
  readonly code: string;
  readonly message: string;
}

/**
 * Semantic validation of a policy against a concrete module blueprint. A policy is
 * only deployable if the attempt runner can actually enforce/cue every rule, so we
 * reject rules that reference classes not in the module or tools not available on
 * eligible items (§11: no prose-only actions).
 */
export function validatePolicy(policy: Policy, blueprint: ModuleBlueprint): PolicyProblem[] {
  const problems: PolicyProblem[] = [];
  const total = blueprint.totalTimeSec;
  const classesInModule = new Set(blueprint.slots.map((s) => s.questionClass));
  const eligibleClasses = new Set(
    blueprint.slots.filter((s) => s.toolEligible).map((s) => s.questionClass),
  );

  let reserveTotal = 0;
  const capScopes = new Set<string>();

  for (const rule of policy.rules) {
    switch (rule.kind) {
      case 'time-cap':
        if (!(rule.capSec > 0) || !Number.isFinite(rule.capSec)) {
          problems.push({ code: 'bad-cap', message: 'time-cap capSec must be > 0' });
        }
        if (rule.questionClass !== undefined && !classesInModule.has(rule.questionClass)) {
          problems.push({
            code: 'cap-unknown-class',
            message: `time-cap references class "${rule.questionClass}" absent from module`,
          });
        }
        {
          const scope = rule.questionClass ?? '__global__';
          if (capScopes.has(scope)) {
            problems.push({
              code: 'duplicate-cap-scope',
              message: `multiple time-caps for scope "${scope}"`,
            });
          }
          capScopes.add(scope);
        }
        break;
      case 'reserve-review':
        if (!(rule.seconds > 0))
          problems.push({ code: 'bad-reserve', message: 'reserve-review seconds must be > 0' });
        reserveTotal += rule.seconds;
        break;
      case 'endgame-guess':
        if (!(rule.whenRemainingSec > 0 && rule.whenRemainingSec < total)) {
          problems.push({
            code: 'bad-endgame',
            message: `endgame-guess whenRemainingSec must be in (0, ${total})`,
          });
        }
        break;
      case 'tool-first':
        if (!eligibleClasses.has(rule.questionClass)) {
          problems.push({
            code: 'tool-first-unsupported',
            message: `tool-first for "${rule.questionClass}" but no tool-eligible slot of that class in the module`,
          });
        }
        break;
    }
  }

  if (reserveTotal >= total) {
    problems.push({
      code: 'reserve-exceeds-budget',
      message: `reserved ${reserveTotal}s ≥ total ${total}s`,
    });
  }

  return problems;
}
