import { describe, it, expect } from 'vitest';
import { asLearnerId, asSha256Hex, type DecisionReceipt } from '@shadowsat/contracts';
import { InMemoryKv } from './kv/memory.js';
import { LearnerRepository, type LearnerExport } from './repository.js';
import { runMigrations } from './migrations.js';
import { CorruptRecordError, ImportError } from './errors.js';

async function repo(): Promise<{ kv: InMemoryKv; repo: LearnerRepository }> {
  const kv = new InMemoryKv();
  return { kv, repo: await LearnerRepository.open(kv) };
}

describe('import hardening', () => {
  it('rejects a bundle with a non-string learnerId', async () => {
    const { repo: r } = await repo();
    const bad = { schemaVersion: 1, learnerId: 42, attempts: [] } as unknown as LearnerExport;
    await expect(r.importLearner(bad)).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects a bundle whose attempts is not an array', async () => {
    const { repo: r } = await repo();
    const bad = { schemaVersion: 1, learnerId: 'L1', attempts: 'nope' } as unknown as LearnerExport;
    await expect(r.importLearner(bad)).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects a bundle with a malformed attempt', async () => {
    const { repo: r } = await repo();
    const bad = {
      schemaVersion: 1,
      learnerId: 'L1',
      attempts: [{ attemptId: 5, events: [] }],
    } as unknown as LearnerExport;
    await expect(r.importLearner(bad)).rejects.toThrow(/malformed attempt/);
  });

  it('rejects a bundle from a newer schema', async () => {
    const { repo: r } = await repo();
    const bad = { schemaVersion: 999, learnerId: 'L1', attempts: [] } as unknown as LearnerExport;
    await expect(r.importLearner(bad)).rejects.toThrow(/newer/);
  });

  it('round-trips an empty learner (no attempts)', async () => {
    const { repo: r } = await repo();
    const id = await r.createLearner(asLearnerId('L1'));
    const bundle = await r.exportLearner(id);
    const { repo: r2 } = await repo();
    await expect(r2.importLearner(bundle)).resolves.toBe(id);
  });
});

describe('storage failure hardening', () => {
  it('throws a typed error on a corrupt schema marker', async () => {
    const kv = new InMemoryKv();
    await kv.set('meta:schemaVersion', 'not-a-number');
    await expect(runMigrations(kv)).rejects.toThrow(/[Cc]orrupt/);
  });

  it('surfaces corruption on each artifact type rather than returning garbage', async () => {
    const { kv, repo: r } = await repo();
    const id = await r.createLearner(asLearnerId('L1'));
    kv._poke(`twin:${id}:latest`, '{bad');
    kv._poke(`fidelity:${id}:latest`, 'also bad');
    await expect(r.getLatestTwin(id)).rejects.toBeInstanceOf(CorruptRecordError);
    await expect(r.getLatestFidelity(id)).rejects.toBeInstanceOf(CorruptRecordError);
  });

  it('a corrupt receipt index does not crash unrelated reads', async () => {
    const { kv, repo: r } = await repo();
    const id = await r.createLearner(asLearnerId('L1'));
    const receipt = { receiptDigest: asSha256Hex('a'.repeat(64)) } as unknown as DecisionReceipt;
    await r.putReceipt(id, receipt);
    // Unrelated artifact still reads fine.
    expect(await r.getDeployedPolicy(id)).toBeUndefined();
    kv._poke(`receiptIndex:${id}`, 'corrupt');
    await expect(r.listReceipts(id)).rejects.toBeInstanceOf(CorruptRecordError);
  });
});
