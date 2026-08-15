import { describe, it, expect } from 'vitest';
import {
  EVIDENCE_CLASS,
  asLearnerId,
  asQuestionId,
  asSha256Hex,
  type AttemptFeatures,
  type ModuleSlot,
  type QuestionFeature,
} from '@shadowsat/contracts';
import { fitTwin } from '../twin/fit.js';
import { defineBlueprint } from '../simulation/blueprint.js';
import { definePolicy, NATURAL_POLICY } from '../policy/policy.js';
import { generateCandidates } from '../policy/generate.js';
import { optimizePolicy, DEFAULT_OBJECTIVE } from './optimize.js';

let qn = 0;
function linear(correct: boolean): QuestionFeature {
  qn += 1;
  return {
    questionId: asQuestionId(`q-${qn}`),
    questionClass: 'math.linear',
    section: 'math',
    difficulty: 2,
    position: 0,
    normalizedPosition: 0,
    engaged: true,
    answered: true,
    correct,
    activeMs: 30_000,
    logActiveMs: Math.log(30_000),
    stalled: false,
    flagged: false,
    revisited: false,
    answerChanged: false,
    toolEligible: false,
    toolUsed: false,
  };
}
function attempt(seal: string): AttemptFeatures {
  const rows = Array.from({ length: 6 }, (_, i) => linear(i < 5));
  return {
    attemptId: asQuestionId(seal) as unknown as AttemptFeatures['attemptId'],
    learnerId: asLearnerId('L1'),
    contentVersion: asQuestionId('t') as unknown as AttemptFeatures['contentVersion'],
    sealedDigest: asSha256Hex(seal.padEnd(64, '0')),
    evidenceClass: EVIDENCE_CLASS.observed,
    plannedCount: 6,
    engagedCount: 6,
    answeredCount: 6,
    unansweredCount: 0,
    correctCount: 5,
    completionRate: 1,
    stallCount: 0,
    questionFeatures: rows,
    featureConfigDigest: asSha256Hex('c'.repeat(64)),
    featuresDigest: asSha256Hex('f'.repeat(64)),
  };
}
const twin = fitTwin(asLearnerId('L1'), ['a', 'b', 'c'].map(attempt));

const slots: ModuleSlot[] = Array.from({ length: 6 }, (_, i) => ({
  questionId: asQuestionId(`s${i}`),
  questionClass: 'math.linear',
  section: 'math',
  difficulty: 2,
  kind: 'mcq',
  estimatedTimeMaxSec: 40,
  toolEligible: false,
}));

const req = { worlds: 400, seedBase: 'opt' };

describe('optimizePolicy', () => {
  it('KEEPs the natural policy when time is ample (no candidate helps)', () => {
    const loose = defineBlueprint('loose', slots, 600);
    const candidates = generateCandidates(twin, loose);
    const decision = optimizePolicy(twin, loose, candidates, NATURAL_POLICY, req);
    expect(decision.action).toBe('KEEP_POLICY');
    expect(decision.selectedPolicyId).toBe(NATURAL_POLICY.policyId);
  });

  it('SWITCHes to a completion-boosting policy under time pressure', () => {
    const tight = defineBlueprint('tight', slots, 66);
    const candidates = generateCandidates(twin, tight);
    const decision = optimizePolicy(twin, tight, candidates, NATURAL_POLICY, req);
    expect(decision.action).toBe('SWITCH_POLICY');
    expect(decision.selectedPolicyId).not.toBe(NATURAL_POLICY.policyId);
    expect(decision.switchProbability).toBeGreaterThanOrEqual(
      DEFAULT_OBJECTIVE.minSwitchProbability,
    );
    expect(decision.expectedUtilityDelta).toBeGreaterThanOrEqual(DEFAULT_OBJECTIVE.minUtilityDelta);
    // Rankings are sorted by utility descending.
    for (let i = 1; i < decision.rankings.length; i++) {
      expect(decision.rankings[i - 1]!.utility).toBeGreaterThanOrEqual(
        decision.rankings[i]!.utility,
      );
    }
  });

  it('returns COLLECT_MORE_EVIDENCE when a gain exists but confidence is too low', () => {
    const tight = defineBlueprint('tight', slots, 66);
    const candidates = generateCandidates(twin, tight);
    const strict = { ...DEFAULT_OBJECTIVE, minSwitchProbability: 0.999 };
    const decision = optimizePolicy(twin, tight, candidates, NATURAL_POLICY, req, strict);
    expect(decision.action).toBe('COLLECT_MORE_EVIDENCE');
    expect(decision.selectedPolicyId).toBe(NATURAL_POLICY.policyId);
  });

  it('is deterministic (stable decision digest)', () => {
    const tight = defineBlueprint('tight', slots, 66);
    const candidates = generateCandidates(twin, tight);
    const a = optimizePolicy(twin, tight, candidates, NATURAL_POLICY, req);
    const b = optimizePolicy(twin, tight, candidates, NATURAL_POLICY, req);
    expect(a.decisionDigest).toBe(b.decisionDigest);
  });

  it('always evaluates the current policy even if absent from candidates', () => {
    const tight = defineBlueprint('tight', slots, 66);
    const lone = definePolicy('Cap 10s', [{ kind: 'time-cap', capSec: 10, onCap: 'guess' }]);
    const decision = optimizePolicy(twin, tight, [lone], NATURAL_POLICY, req);
    const ids = decision.rankings.map((r) => r.policyId);
    expect(ids).toContain(NATURAL_POLICY.policyId);
    expect(ids).toContain(lone.policyId);
  });
});
