import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type ModuleSlot,
  type QuestionFeature,
  type Section,
} from '@shadowsat/contracts';
import { fitTwin } from '../twin/fit.js';
import { defineBlueprint } from '../simulation/blueprint.js';
import { definePolicy } from './policy.js';
import { validatePolicy } from './validate.js';
import { generateCandidates } from './generate.js';

let qn = 0;
function qf(
  questionClass: string,
  section: Section,
  correct: boolean,
  activeMs: number,
  opts: Partial<QuestionFeature> = {},
): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass,
    section,
    difficulty: 3,
    position: 0,
    normalizedPosition: 0,
    engaged: true,
    answered: true,
    correct,
    activeMs,
    logActiveMs: Math.log(activeMs),
    stalled: false,
    flagged: false,
    revisited: false,
    answerChanged: false,
    toolEligible: opts.toolEligible ?? false,
    toolUsed: opts.toolUsed ?? false,
  };
}

function wrap(rows: QuestionFeature[], seal: string): AttemptFeatures {
  return {
    attemptId: asQuestionId(seal) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(seal.padEnd(64, '0')),
    evidenceClass: EVIDENCE_CLASS.observed,
    plannedCount: rows.length,
    engagedCount: rows.length,
    answeredCount: rows.length,
    unansweredCount: 0,
    correctCount: rows.filter((r) => r.correct).length,
    completionRate: 1,
    stallCount: 0,
    questionFeatures: rows,
    featureConfigDigest: asSha256Hex('c'.repeat(64)),
    featuresDigest: asSha256Hex('f'.repeat(64)),
  };
}

// A learner slow on ratios, fast on linear, with a positive tool-use association.
function attempt(seal: string): AttemptFeatures {
  return wrap(
    [
      ...Array.from({ length: 3 }, () =>
        qf('math.ratios', 'math', true, 50_000, { toolEligible: true, toolUsed: true }),
      ),
      ...Array.from({ length: 3 }, () =>
        qf('math.ratios', 'math', false, 50_000, { toolEligible: true, toolUsed: false }),
      ),
      ...Array.from({ length: 6 }, () => qf('math.linear', 'math', true, 25_000)),
    ],
    seal,
  );
}

const twin = fitTwin(asLearnerId('L1'), ['a', 'b'].map(attempt));

const slot = (id: string, cls: string, toolEligible: boolean): ModuleSlot => ({
  questionId: asQuestionId(id),
  questionClass: cls,
  section: 'math',
  difficulty: 3,
  kind: 'mcq',
  estimatedTimeMaxSec: 45,
  toolEligible,
});
const blueprint = defineBlueprint(
  'm',
  [
    ...Array.from({ length: 4 }, (_, i) => slot(`r${i}`, 'math.ratios', true)),
    ...Array.from({ length: 4 }, (_, i) => slot(`l${i}`, 'math.linear', false)),
  ],
  200,
);

describe('validatePolicy', () => {
  it('accepts a deployable policy', () => {
    const p = definePolicy('ok', [
      { kind: 'time-cap', capSec: 30, onCap: 'guess' },
      { kind: 'reserve-review', seconds: 40 },
    ]);
    expect(validatePolicy(p, blueprint)).toEqual([]);
  });

  it('rejects tool-first with no eligible slot of that class', () => {
    const p = definePolicy('bad-tool', [{ kind: 'tool-first', questionClass: 'math.linear' }]);
    expect(validatePolicy(p, blueprint).map((x) => x.code)).toContain('tool-first-unsupported');
  });

  it('rejects a cap referencing a class not in the module', () => {
    const p = definePolicy('bad-class', [
      { kind: 'time-cap', questionClass: 'rw.boundaries', capSec: 20, onCap: 'guess' },
    ]);
    expect(validatePolicy(p, blueprint).map((x) => x.code)).toContain('cap-unknown-class');
  });

  it('rejects reserve exceeding the budget and out-of-range endgame', () => {
    expect(
      validatePolicy(definePolicy('r', [{ kind: 'reserve-review', seconds: 500 }]), blueprint).map(
        (x) => x.code,
      ),
    ).toContain('reserve-exceeds-budget');
    expect(
      validatePolicy(
        definePolicy('e', [{ kind: 'endgame-guess', whenRemainingSec: 9999 }]),
        blueprint,
      ).map((x) => x.code),
    ).toContain('bad-endgame');
  });
});

describe('generateCandidates', () => {
  const candidates = generateCandidates(twin, blueprint);

  it('always includes the natural policy', () => {
    expect(candidates[0]!.name).toContain('Natural');
    expect(candidates[0]!.rules).toEqual([]);
  });

  it('emits only deployable, de-duplicated candidates', () => {
    const ids = candidates.map((c) => c.policyDigest);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of candidates) expect(validatePolicy(c, blueprint)).toEqual([]);
  });

  it('proposes a class cap for the slow class and tool-first for the eligible+positive class', () => {
    const names = candidates.map((c) => c.name);
    expect(names.some((n) => n.includes('math.ratios'))).toBe(true);
    expect(
      candidates.some((c) =>
        c.rules.some((r) => r.kind === 'tool-first' && r.questionClass === 'math.ratios'),
      ),
    ).toBe(true);
    // No tool-first for the non-eligible class.
    expect(
      candidates.some((c) =>
        c.rules.some((r) => r.kind === 'tool-first' && r.questionClass === 'math.linear'),
      ),
    ).toBe(false);
  });

  it('is deterministic and bounded', () => {
    const again = generateCandidates(twin, blueprint);
    expect(again.map((c) => c.policyDigest)).toEqual(candidates.map((c) => c.policyDigest));
    expect(candidates.length).toBeLessThanOrEqual(20);
  });
});
