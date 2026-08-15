import {
  SCHEMA_VERSION,
  asLearnerId,
  type AttemptId,
  type DecisionReceipt,
  type FidelityReport,
  type LearnerId,
  type Policy,
  type SealedAttempt,
  type ShadowEvent,
  type TwinSnapshot,
  type VerificationReceipt,
} from '@shadowsat/contracts';
import type { KvDriver } from './kv/driver.js';
import { runMigrations, type Migration } from './migrations.js';
import { CorruptRecordError, ImportError } from './errors.js';

export interface LearnerMeta {
  readonly learnerId: LearnerId;
  readonly createdSchemaVersion: number;
}

export interface LearnerExport {
  readonly schemaVersion: number;
  readonly learnerId: LearnerId;
  readonly attempts: readonly { attemptId: string; events: ShadowEvent[] }[];
  readonly deployedPolicy?: Policy;
  readonly receipts: readonly DecisionReceipt[];
  readonly verifications: readonly VerificationReceipt[];
}

const k = {
  learner: (id: string) => `learner:${id}`,
  attemptsIndex: (id: string) => `attempts:${id}`,
  events: (id: string, a: string) => `events:${id}:${a}`,
  sealed: (id: string, a: string) => `sealed:${id}:${a}`,
  twinLatest: (id: string) => `twin:${id}:latest`,
  fidelityLatest: (id: string) => `fidelity:${id}:latest`,
  receipt: (id: string, d: string) => `receipt:${id}:${d}`,
  receiptIndex: (id: string) => `receiptIndex:${id}`,
  verification: (id: string, d: string) => `verification:${id}:${d}`,
  verificationIndex: (id: string) => `verificationIndex:${id}`,
  deployedPolicy: (id: string) => `deployedPolicy:${id}`,
};

function newLearnerId(): LearnerId {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `L-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
  return asLearnerId(uuid);
}

/**
 * Typed, offline-first learner store. Raw events are the append-only source of
 * truth; everything else is derived and replaceable. No PII is required or stored.
 */
export class LearnerRepository {
  private constructor(private readonly kv: KvDriver) {}

  static async open(kv: KvDriver, migrations?: readonly Migration[]): Promise<LearnerRepository> {
    await runMigrations(kv, migrations);
    return new LearnerRepository(kv);
  }

  private async getJson<T>(key: string): Promise<T | undefined> {
    const raw = await this.kv.get(key);
    if (raw === undefined) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch (e) {
      throw new CorruptRecordError(key, e instanceof Error ? e.message : 'invalid JSON');
    }
  }
  private setJson(key: string, value: unknown): Promise<void> {
    return this.kv.set(key, JSON.stringify(value));
  }

  async createLearner(id: LearnerId = newLearnerId()): Promise<LearnerId> {
    const meta: LearnerMeta = { learnerId: id, createdSchemaVersion: SCHEMA_VERSION };
    await this.setJson(k.learner(id as string), meta);
    return id;
  }

  async listLearners(): Promise<LearnerId[]> {
    const keys = await this.kv.keys('learner:');
    return keys.map((key) => asLearnerId(key.slice('learner:'.length)));
  }

  async hasLearner(id: LearnerId): Promise<boolean> {
    return (await this.kv.get(k.learner(id as string))) !== undefined;
  }

  // --- Raw events (append-only) ---
  async appendEvents(
    id: LearnerId,
    attemptId: AttemptId,
    events: readonly ShadowEvent[],
  ): Promise<void> {
    const key = k.events(id as string, attemptId as string);
    const existing = (await this.getJson<ShadowEvent[]>(key)) ?? [];
    await this.setJson(key, [...existing, ...events]);
  }
  async getEvents(id: LearnerId, attemptId: AttemptId): Promise<ShadowEvent[]> {
    return (await this.getJson<ShadowEvent[]>(k.events(id as string, attemptId as string))) ?? [];
  }

  // --- Sealed attempts (ordered) ---
  async putSealed(id: LearnerId, sealed: SealedAttempt): Promise<void> {
    const idxKey = k.attemptsIndex(id as string);
    const order = (await this.getJson<string[]>(idxKey)) ?? [];
    if (!order.includes(sealed.attemptId as string)) {
      await this.setJson(idxKey, [...order, sealed.attemptId]);
    }
    await this.setJson(k.sealed(id as string, sealed.attemptId as string), sealed);
  }
  async listSealed(id: LearnerId): Promise<SealedAttempt[]> {
    const order = (await this.getJson<string[]>(k.attemptsIndex(id as string))) ?? [];
    const out: SealedAttempt[] = [];
    for (const attemptId of order) {
      const s = await this.getJson<SealedAttempt>(k.sealed(id as string, attemptId));
      if (s) out.push(s);
    }
    return out;
  }

  // --- Derived artifacts ---
  putTwin(id: LearnerId, twin: TwinSnapshot): Promise<void> {
    return this.setJson(k.twinLatest(id as string), twin);
  }
  getLatestTwin(id: LearnerId): Promise<TwinSnapshot | undefined> {
    return this.getJson<TwinSnapshot>(k.twinLatest(id as string));
  }
  putFidelity(id: LearnerId, report: FidelityReport): Promise<void> {
    return this.setJson(k.fidelityLatest(id as string), report);
  }
  getLatestFidelity(id: LearnerId): Promise<FidelityReport | undefined> {
    return this.getJson<FidelityReport>(k.fidelityLatest(id as string));
  }

  async putReceipt(id: LearnerId, receipt: DecisionReceipt): Promise<void> {
    const idxKey = k.receiptIndex(id as string);
    const idx = (await this.getJson<string[]>(idxKey)) ?? [];
    if (!idx.includes(receipt.receiptDigest as string)) {
      await this.setJson(idxKey, [...idx, receipt.receiptDigest]);
    }
    await this.setJson(k.receipt(id as string, receipt.receiptDigest as string), receipt);
  }
  async listReceipts(id: LearnerId): Promise<DecisionReceipt[]> {
    const idx = (await this.getJson<string[]>(k.receiptIndex(id as string))) ?? [];
    const out: DecisionReceipt[] = [];
    for (const d of idx) {
      const r = await this.getJson<DecisionReceipt>(k.receipt(id as string, d));
      if (r) out.push(r);
    }
    return out;
  }
  async getLatestReceipt(id: LearnerId): Promise<DecisionReceipt | undefined> {
    const list = await this.listReceipts(id);
    return list[list.length - 1];
  }

  async putVerification(id: LearnerId, v: VerificationReceipt): Promise<void> {
    const idxKey = k.verificationIndex(id as string);
    const idx = (await this.getJson<string[]>(idxKey)) ?? [];
    if (!idx.includes(v.verificationDigest as string)) {
      await this.setJson(idxKey, [...idx, v.verificationDigest]);
    }
    await this.setJson(k.verification(id as string, v.verificationDigest as string), v);
  }
  async listVerifications(id: LearnerId): Promise<VerificationReceipt[]> {
    const idx = (await this.getJson<string[]>(k.verificationIndex(id as string))) ?? [];
    const out: VerificationReceipt[] = [];
    for (const d of idx) {
      const v = await this.getJson<VerificationReceipt>(k.verification(id as string, d));
      if (v) out.push(v);
    }
    return out;
  }

  setDeployedPolicy(id: LearnerId, policy: Policy): Promise<void> {
    return this.setJson(k.deployedPolicy(id as string), policy);
  }
  getDeployedPolicy(id: LearnerId): Promise<Policy | undefined> {
    return this.getJson<Policy>(k.deployedPolicy(id as string));
  }

  // --- Export / import (device transfer; explicit user action) ---
  async exportLearner(id: LearnerId): Promise<LearnerExport> {
    const order = (await this.getJson<string[]>(k.attemptsIndex(id as string))) ?? [];
    const attempts: { attemptId: string; events: ShadowEvent[] }[] = [];
    for (const attemptId of order) {
      attempts.push({ attemptId, events: await this.getEvents(id, attemptId as AttemptId) });
    }
    const deployedPolicy = await this.getDeployedPolicy(id);
    return {
      schemaVersion: SCHEMA_VERSION,
      learnerId: id,
      attempts,
      ...(deployedPolicy ? { deployedPolicy } : {}),
      receipts: await this.listReceipts(id),
      verifications: await this.listVerifications(id),
    };
  }

  async importLearner(bundle: LearnerExport): Promise<LearnerId> {
    if (bundle.schemaVersion > SCHEMA_VERSION) {
      throw new ImportError(
        `bundle schema v${bundle.schemaVersion} newer than engine v${SCHEMA_VERSION}`,
      );
    }
    if (
      typeof bundle.learnerId !== 'string' ||
      !bundle.learnerId ||
      !Array.isArray(bundle.attempts)
    ) {
      throw new ImportError('bundle missing learnerId or attempts');
    }
    for (const a of bundle.attempts) {
      if (!a || typeof a.attemptId !== 'string' || !Array.isArray(a.events)) {
        throw new ImportError('bundle contains a malformed attempt (need attemptId + events[])');
      }
    }
    const id = bundle.learnerId;
    await this.createLearner(id);
    for (const a of bundle.attempts) {
      await this.appendEvents(id, a.attemptId as AttemptId, a.events);
    }
    if (bundle.deployedPolicy) await this.setDeployedPolicy(id, bundle.deployedPolicy);
    for (const r of bundle.receipts ?? []) await this.putReceipt(id, r);
    for (const v of bundle.verifications ?? []) await this.putVerification(id, v);
    return id;
  }

  async deleteLearner(id: LearnerId): Promise<void> {
    for (const prefix of [
      `learner:${id}`,
      `attempts:${id}`,
      `events:${id}:`,
      `sealed:${id}:`,
      `twin:${id}:`,
      `fidelity:${id}:`,
      `receipt:${id}:`,
      `receiptIndex:${id}`,
      `verification:${id}:`,
      `verificationIndex:${id}`,
      `deployedPolicy:${id}`,
    ]) {
      for (const key of await this.kv.keys(prefix)) await this.kv.delete(key);
    }
  }
}
