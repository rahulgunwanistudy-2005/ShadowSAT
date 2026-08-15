import { describe, it, expect } from 'vitest';
import {
  asContentVersion,
  asLearnerId,
  asQuestionId,
  asSessionId,
  asAttemptId,
  asSha256Hex,
  type DecisionReceipt,
  type McqQuestion,
  type Question,
  type SealedAttempt,
  type ShadowEvent,
} from '@shadowsat/contracts';
import {
  LedgerBuilder,
  definePolicy,
  reconstructAttempt,
  type QuestionResolver,
} from '@shadowsat/core';
import { InMemoryKv } from './kv/memory.js';
import { LearnerRepository } from './repository.js';
import { runMigrations, readSchemaVersion } from './migrations.js';
import { CorruptRecordError } from './errors.js';

const q: McqQuestion = {
  kind: 'mcq',
  questionId: asQuestionId('q1'),
  contentVersion: asContentVersion('t'),
  section: 'math',
  domain: 'd',
  skill: 's',
  questionClass: 'math.linear',
  difficulty: 2,
  estimatedTime: { min: 20, max: 40 },
  toolEligible: false,
  representationTags: ['x'],
  provenance: 'original',
  prompt: 'x?',
  choices: [
    { id: 'A', text: '1' },
    { id: 'B', text: '2' },
    { id: 'C', text: '3' },
    { id: 'D', text: '4' },
  ],
  answerKey: { correctChoiceId: 'C' },
};
const resolver: QuestionResolver = {
  getQuestion: (id) => (id === q.questionId ? (q as Question) : undefined),
};

function seal(attempt: string): { events: ShadowEvent[]; sealed: SealedAttempt } {
  const b = new LedgerBuilder({
    attemptId: asAttemptId(attempt),
    sessionId: asSessionId(attempt),
    learnerId: asLearnerId('L1'),
    moduleId: 'm',
    contentVersion: asContentVersion('t'),
    plannedQuestionIds: [q.questionId],
  });
  const events = b
    .present(q.questionId)
    .wait(20_000)
    .select(q.questionId, { kind: 'mcq', choiceId: 'C' })
    .submitQuestion(q.questionId, { kind: 'mcq', choiceId: 'C' })
    .submitAttempt('completed');
  const r = reconstructAttempt(events, resolver);
  if (!r.ok) throw new Error('recon failed');
  return { events: [...events], sealed: r.sealed };
}

describe('runMigrations', () => {
  it('stamps a fresh store at the current schema', async () => {
    const kv = new InMemoryKv();
    await runMigrations(kv, [], 3);
    expect(await readSchemaVersion(kv)).toBe(3);
  });

  it('applies ordered migrations from an older store', async () => {
    const kv = new InMemoryKv();
    await kv.set('meta:schemaVersion', '1');
    const applied: number[] = [];
    await runMigrations(
      kv,
      [
        { to: 3, up: async () => void applied.push(3) },
        { to: 2, up: async () => void applied.push(2) },
      ],
      3,
    );
    expect(applied).toEqual([2, 3]);
    expect(await readSchemaVersion(kv)).toBe(3);
  });

  it('refuses to downgrade a newer store', async () => {
    const kv = new InMemoryKv();
    await kv.set('meta:schemaVersion', '9');
    await expect(runMigrations(kv, [], 3)).rejects.toThrow(/newer/);
  });
});

describe('LearnerRepository', () => {
  it('creates and lists learners; state survives reopening the same store', async () => {
    const kv = new InMemoryKv();
    const repo = await LearnerRepository.open(kv);
    const id = await repo.createLearner();
    expect(await repo.listLearners()).toEqual([id]);
    const repo2 = await LearnerRepository.open(kv); // "restart"
    expect(await repo2.hasLearner(id)).toBe(true);
  });

  it('appends raw events and stores sealed attempts in order', async () => {
    const repo = await LearnerRepository.open(new InMemoryKv());
    const id = await repo.createLearner(asLearnerId('L1'));
    const a = seal('a');
    const b = seal('b');
    await repo.appendEvents(id, asAttemptId('a'), a.events);
    await repo.putSealed(id, a.sealed);
    await repo.putSealed(id, b.sealed);
    const list = await repo.listSealed(id);
    expect(list.map((s) => s.attemptId)).toEqual([a.sealed.attemptId, b.sealed.attemptId]);
    expect((await repo.getEvents(id, asAttemptId('a'))).length).toBe(a.events.length);
  });

  it('round-trips derived artifacts and the deployed policy', async () => {
    const repo = await LearnerRepository.open(new InMemoryKv());
    const id = await repo.createLearner(asLearnerId('L1'));
    const policy = definePolicy('cap', [{ kind: 'time-cap', capSec: 20, onCap: 'guess' }]);
    await repo.setDeployedPolicy(id, policy);
    expect((await repo.getDeployedPolicy(id))?.policyId).toBe(policy.policyId);

    const receipt = {
      receiptDigest: asSha256Hex('a'.repeat(64)),
      action: 'KEEP_POLICY',
    } as unknown as DecisionReceipt;
    await repo.putReceipt(id, receipt);
    expect((await repo.getLatestReceipt(id))?.receiptDigest).toBe(receipt.receiptDigest);
  });

  it('exports and imports a learner into a fresh store', async () => {
    const repo = await LearnerRepository.open(new InMemoryKv());
    const id = await repo.createLearner(asLearnerId('L1'));
    const a = seal('a');
    await repo.appendEvents(id, asAttemptId('a'), a.events);
    await repo.putSealed(id, a.sealed);
    const bundle = await repo.exportLearner(id);

    const repo2 = await LearnerRepository.open(new InMemoryKv());
    const importedId = await repo2.importLearner(bundle);
    expect(importedId).toBe(id);
    expect((await repo2.getEvents(id, asAttemptId('a'))).length).toBe(a.events.length);
  });

  it('rejects a corrupt record on read', async () => {
    const kv = new InMemoryKv();
    const repo = await LearnerRepository.open(kv);
    const id = await repo.createLearner(asLearnerId('L1'));
    kv._poke(`deployedPolicy:${id}`, '{ not valid json');
    await expect(repo.getDeployedPolicy(id)).rejects.toBeInstanceOf(CorruptRecordError);
  });

  it('deletes a learner completely', async () => {
    const kv = new InMemoryKv();
    const repo = await LearnerRepository.open(kv);
    const id = await repo.createLearner(asLearnerId('L1'));
    await repo.putSealed(id, seal('a').sealed);
    await repo.deleteLearner(id);
    expect(await repo.hasLearner(id)).toBe(false);
    expect(await kv.keys(`sealed:${id}`)).toEqual([]);
  });
});
