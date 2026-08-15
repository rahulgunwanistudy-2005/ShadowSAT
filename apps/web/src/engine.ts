import type {
  DecisionReceipt,
  FidelityReport,
  LearnerId,
  PolicyDecision,
  SealedAttempt,
  ShadowEvent,
  TwinSnapshot,
  VerificationReceipt,
} from '@shadowsat/contracts';
import {
  extractAttemptFeatures,
  NATURAL_POLICY,
  reconstructAttempt,
  runDecisionPipeline,
  verifyRetest,
} from '@shadowsat/core';
import type { LearnerRepository } from '@shadowsat/persistence';
import { BASELINE_MODULE, resolver } from './module.js';

const WORLDS = 200;

export async function sealAndStore(
  repo: LearnerRepository,
  learnerId: LearnerId,
  events: readonly ShadowEvent[],
): Promise<SealedAttempt> {
  const r = reconstructAttempt(events, resolver);
  if (!r.ok) throw new Error(`reconstruction failed: ${r.problems.map((p) => p.code).join(', ')}`);
  await repo.putSealed(learnerId, r.sealed);
  return r.sealed;
}

export interface AnalysisResult {
  twin: TwinSnapshot;
  fidelity: FidelityReport;
  receipt: DecisionReceipt;
  decision?: PolicyDecision;
}

/** Fit → fidelity → decide → deploy, persisting every artifact. */
export async function analyze(
  repo: LearnerRepository,
  learnerId: LearnerId,
): Promise<AnalysisResult> {
  const orderedSealed = await repo.listSealed(learnerId);
  if (orderedSealed.length === 0) throw new Error('no attempts to analyze');
  const currentPolicy = (await repo.getDeployedPolicy(learnerId)) ?? NATURAL_POLICY;
  const result = runDecisionPipeline({
    learnerId,
    orderedSealed,
    resolver,
    blueprint: BASELINE_MODULE,
    currentPolicy,
    worlds: WORLDS,
    seedBase: learnerId as string,
  });
  await repo.putTwin(learnerId, result.twin);
  await repo.putFidelity(learnerId, result.fidelity);
  await repo.putReceipt(learnerId, result.receipt);
  await repo.setDeployedPolicy(learnerId, result.receipt.selectedPolicy);
  return {
    twin: result.twin,
    fidelity: result.fidelity,
    receipt: result.receipt,
    ...(result.decision ? { decision: result.decision } : {}),
  };
}

/** Verify the most recent attempt (retest) against the decision that preceded it. */
export async function tryVerifyRetest(
  repo: LearnerRepository,
  learnerId: LearnerId,
): Promise<VerificationReceipt | undefined> {
  const sealed = await repo.listSealed(learnerId);
  if (sealed.length < 2) return undefined;
  const receipts = await repo.listReceipts(learnerId);
  const prior = [...receipts]
    .reverse()
    .find((r) => r.gateAllowed && r.sourceSealedDigests.length === sealed.length - 1);
  if (!prior) return undefined;
  const priorFeatures = sealed.slice(0, -1).map((s) => extractAttemptFeatures(s, resolver));
  const retestSealed = sealed[sealed.length - 1]!;
  const v = verifyRetest({ learnerId, priorReceipt: prior, priorFeatures, retestSealed, resolver });
  await repo.putVerification(learnerId, v);
  return v;
}
