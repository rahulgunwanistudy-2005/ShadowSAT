import { describe, it, expect } from 'vitest';
import {
  asAttemptId,
  asContentVersion,
  asLearnerId,
  asQuestionId,
  asSessionId,
  type McqQuestion,
  type ModuleSlot,
  type Question,
  type SealedAttempt,
} from '@shadowsat/contracts';
import { LedgerBuilder } from '../telemetry/ledger-builder.js';
import { reconstructAttempt, type QuestionResolver } from '../telemetry/reconstruct.js';
import { defineBlueprint } from '../simulation/blueprint.js';
import { NATURAL_POLICY } from '../policy/policy.js';
import { runDecisionPipeline } from '../receipt/pipeline.js';
import { verifyRetest } from './verify.js';

const CV = asContentVersion('t');
const learnerId = asLearnerId('L1');

function mcq(id: string, cls: string, correct: 'A' | 'B'): McqQuestion {
  return {
    kind: 'mcq',
    questionId: asQuestionId(id),
    contentVersion: CV,
    section: cls.startsWith('math') ? 'math' : 'reading-writing',
    domain: 'd',
    skill: 's',
    questionClass: cls,
    difficulty: 3,
    estimatedTime: { min: 20, max: 40 },
    toolEligible: false,
    representationTags: ['x'],
    provenance: 'original',
    prompt: id,
    choices: [
      { id: 'A', text: '1' },
      { id: 'B', text: '2' },
      { id: 'C', text: '3' },
      { id: 'D', text: '4' },
    ],
    answerKey: { correctChoiceId: correct },
  };
}
const bank: McqQuestion[] = [
  ...Array.from({ length: 6 }, (_, i) => mcq(`lin-${i}`, 'math.linear', 'A')),
  ...Array.from({ length: 6 }, (_, i) => mcq(`bnd-${i}`, 'rw.boundaries', 'B')),
];
const resolver: QuestionResolver = {
  getQuestion: (id) => bank.find((q) => q.questionId === id) as Question | undefined,
};
const ids = bank.map((q) => q.questionId);
const slots: ModuleSlot[] = bank.map((q) => ({
  questionId: q.questionId,
  questionClass: q.questionClass,
  section: q.section,
  difficulty: q.difficulty,
  kind: 'mcq',
  estimatedTimeMaxSec: 40,
  toolEligible: false,
}));
const blueprint = defineBlueprint('m', slots, 600);

function builder(seal: string, deployedPolicyId?: string): LedgerBuilder {
  return new LedgerBuilder({
    attemptId: asAttemptId(seal),
    sessionId: asSessionId(seal),
    learnerId,
    moduleId: 'm',
    contentVersion: CV,
    plannedQuestionIds: ids,
    ...(deployedPolicyId !== undefined ? { deployedPolicyId } : {}),
  });
}

// Consistent learner: linear correct (A), boundaries wrong (A instead of B).
function consistent(seal: string, deployedPolicyId?: string): SealedAttempt {
  const b = builder(seal, deployedPolicyId);
  for (const q of bank) {
    // Always pick 'A': correct for linear (key A), wrong for boundaries (key B).
    b.present(q.questionId)
      .wait(28_000)
      .select(q.questionId, { kind: 'mcq', choiceId: 'A' })
      .submitQuestion(q.questionId, { kind: 'mcq', choiceId: 'A' });
  }
  const r = reconstructAttempt(b.submitAttempt('completed'), resolver);
  if (!r.ok) throw new Error('recon failed');
  return r.sealed;
}

const priorSeals = ['a', 'b', 'c', 'd', 'e'];
const priorInput = {
  learnerId,
  orderedSealed: priorSeals.map((s) => consistent(s)),
  resolver,
  blueprint,
  currentPolicy: NATURAL_POLICY,
  worlds: 150,
  seedBase: 'v',
};

describe('verifyRetest (Phase 11)', () => {
  const { receipt, features } = runDecisionPipeline(priorInput);

  it('RETAINs when the retest behavior matches the modeled expectation', () => {
    const retest = consistent('retest-ok', receipt.selectedPolicyId);
    const v = verifyRetest({
      learnerId,
      priorReceipt: receipt,
      priorFeatures: features,
      retestSealed: retest,
      resolver,
    });
    expect(receipt.gateAllowed).toBe(true);
    expect(v.deployedAsExpected).toBe(true);
    expect(v.verdict).toBe('RETAIN_POLICY');
    expect(v.changes.find((c) => c.metric === 'completionRate')).toBeDefined();
    expect(v.refittedTwinDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('REVOKEs when the retest is markedly worse with lower completion', () => {
    // Answer only 3 items (all wrong) then time out → low completion, 0 correct.
    const b = builder('retest-bad', receipt.selectedPolicyId);
    for (const q of bank.slice(0, 3)) {
      b.present(q.questionId)
        .wait(30_000)
        .select(q.questionId, { kind: 'mcq', choiceId: 'D' })
        .submitQuestion(q.questionId, { kind: 'mcq', choiceId: 'D' });
    }
    const r = reconstructAttempt(b.submitAttempt('time-expired'), resolver);
    if (!r.ok) throw new Error('recon failed');
    const v = verifyRetest({
      learnerId,
      priorReceipt: receipt,
      priorFeatures: features,
      retestSealed: r.sealed,
      resolver,
    });
    expect(v.observedCompletion).toBeLessThan(0.5);
    expect(v.verdict).toBe('REVOKE_POLICY');
  });

  it('is deterministic', () => {
    const retest = consistent('retest-ok', receipt.selectedPolicyId);
    const a = verifyRetest({
      learnerId,
      priorReceipt: receipt,
      priorFeatures: features,
      retestSealed: retest,
      resolver,
    });
    const b = verifyRetest({
      learnerId,
      priorReceipt: receipt,
      priorFeatures: features,
      retestSealed: retest,
      resolver,
    });
    expect(a.verificationDigest).toBe(b.verificationDigest);
  });

  it('COLLECTs when the prior decision abstained (gate closed)', () => {
    const single = runDecisionPipeline({ ...priorInput, orderedSealed: [consistent('solo')] });
    expect(single.receipt.gateAllowed).toBe(false);
    const retest = consistent('retest-solo', single.receipt.selectedPolicyId);
    const v = verifyRetest({
      learnerId,
      priorReceipt: single.receipt,
      priorFeatures: single.features,
      retestSealed: retest,
      resolver,
    });
    expect(v.verdict).toBe('COLLECT_MORE_EVIDENCE');
  });
});
