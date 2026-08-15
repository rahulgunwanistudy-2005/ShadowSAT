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
import { runDecisionPipeline, replayReceipt, type DecisionPipelineInput } from './pipeline.js';

const CV = asContentVersion('t');
const learnerId = asLearnerId('L1');

function mcq(id: string, cls: string, correct: 'A' | 'B' | 'C' | 'D'): McqQuestion {
  return {
    kind: 'mcq',
    questionId: asQuestionId(id),
    contentVersion: CV,
    section: cls.startsWith('math') ? 'math' : 'reading-writing',
    domain: 'd',
    skill: 's',
    questionClass: cls,
    difficulty: 3,
    estimatedTime: { min: 20, max: cls.startsWith('math') ? 40 : 55 },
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
  ...Array.from({ length: 6 }, (_, i) => mcq(`linear-${i}`, 'math.linear', 'C')),
  ...Array.from({ length: 6 }, (_, i) => mcq(`bound-${i}`, 'rw.boundaries', 'B')),
];
const resolver: QuestionResolver = {
  getQuestion: (id) => bank.find((q) => q.questionId === id) as Question | undefined,
};
const ids = bank.map((q) => q.questionId);

/** A consistent learner: correct on linear (picks C), wrong on boundaries (picks A). */
function buildAttempt(seal: string): SealedAttempt {
  const b = new LedgerBuilder({
    attemptId: asAttemptId(seal),
    sessionId: asSessionId(seal),
    learnerId,
    moduleId: 'm',
    contentVersion: CV,
    plannedQuestionIds: ids,
  });
  for (const q of bank) {
    const choice = q.questionClass === 'math.linear' ? 'C' : 'A';
    b.present(q.questionId)
      .wait(q.questionClass === 'math.linear' ? 28_000 : 60_000)
      .select(q.questionId, { kind: 'mcq', choiceId: choice })
      .submitQuestion(q.questionId, { kind: 'mcq', choiceId: choice });
  }
  const events = b.submitAttempt('completed');
  const r = reconstructAttempt(events, resolver);
  if (!r.ok) throw new Error('reconstruction failed');
  return r.sealed;
}

const slots: ModuleSlot[] = bank.map((q) => ({
  questionId: q.questionId,
  questionClass: q.questionClass,
  section: q.section,
  difficulty: q.difficulty,
  kind: 'mcq',
  estimatedTimeMaxSec: q.estimatedTime.max,
  toolEligible: false,
}));
const blueprint = defineBlueprint('m', slots, 600);

function input(seals: string[]): DecisionPipelineInput {
  return {
    learnerId,
    orderedSealed: seals.map(buildAttempt),
    resolver,
    blueprint,
    currentPolicy: NATURAL_POLICY,
    worlds: 150,
    seedBase: 'rcpt',
  };
}

describe('runDecisionPipeline + replayReceipt (Phase 10)', () => {
  const seals = ['a', 'b', 'c', 'd', 'e'];

  it('produces an auditable receipt once fidelity is adequate', () => {
    const { receipt, fidelity } = runDecisionPipeline(input(seals));
    expect(fidelity.status).toBe('FIT_ADEQUATE');
    expect(receipt.gateAllowed).toBe(true);
    expect(receipt.worlds).toBe(150);
    expect(['KEEP_POLICY', 'SWITCH_POLICY', 'COLLECT_MORE_EVIDENCE']).toContain(receipt.action);
    expect(receipt.selectedPolicy.policyId).toBe(receipt.selectedPolicyId);
    expect(receipt.sourceSealedDigests.length).toBe(5);
    expect(receipt.receiptDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('replays from the same evidence and regenerates the digest', () => {
    const { receipt } = runDecisionPipeline(input(seals));
    const replay = replayReceipt(receipt, input(seals));
    expect(replay.ok).toBe(true);
    expect(replay.recomputedDigest).toBe(replay.expectedDigest);
    expect(replay.mismatches).toEqual([]);
  });

  it('detects evidence tampering on replay', () => {
    const { receipt } = runDecisionPipeline(input(seals));
    const replay = replayReceipt(receipt, input(['a', 'b', 'c', 'd'])); // one fewer attempt
    expect(replay.ok).toBe(false);
    expect(replay.mismatches.length).toBeGreaterThan(0);
  });

  it('is deterministic (identical receipt digest across runs)', () => {
    expect(runDecisionPipeline(input(seals)).receipt.receiptDigest).toBe(
      runDecisionPipeline(input(seals)).receipt.receiptDigest,
    );
  });

  it('abstains honestly with a single attempt (no simulation)', () => {
    const { receipt } = runDecisionPipeline(input(['a']));
    expect(receipt.gateAllowed).toBe(false);
    expect(receipt.action).toBe('COLLECT_MORE_EVIDENCE');
    expect(receipt.worlds).toBe(0);
    expect(receipt.selectedPolicyId).toBe(NATURAL_POLICY.policyId);
    expect(replayReceipt(receipt, input(['a'])).ok).toBe(true);
  });
});
