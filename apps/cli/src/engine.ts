import {
  asLearnerId,
  type DecisionReceipt,
  type QuestionId,
  type SealedAttempt,
  type ShadowEvent,
  type VerificationReceipt,
} from '@shadowsat/contracts';
import { getQuestion } from '@shadowsat/content';
import {
  defineBlueprint,
  definePolicy,
  extractAttemptFeatures,
  NATURAL_POLICY,
  reconstructAttempt,
  replayReceipt,
  runDecisionPipeline,
  verifyRetest,
  type DecisionPipelineInput,
  type QuestionResolver,
  type ReplayResult,
} from '@shadowsat/core';
import type { AttemptBundle } from './bundle.js';

const resolver: QuestionResolver = { getQuestion: (id: QuestionId) => getQuestion(id) };

function reconstructLedger(events: readonly ShadowEvent[], i: number): SealedAttempt {
  const r = reconstructAttempt(events, resolver);
  if (!r.ok) {
    throw new Error(
      `Ledger #${i} failed reconstruction: ${r.problems.map((p) => p.code).join(', ')}`,
    );
  }
  return r.sealed;
}

function toInput(bundle: AttemptBundle): DecisionPipelineInput {
  const orderedSealed: SealedAttempt[] = bundle.ledgers.map((events, i) =>
    reconstructLedger(events, i),
  );
  const blueprint = defineBlueprint(
    bundle.module.moduleId,
    bundle.module.slots,
    bundle.module.totalTimeSec,
  );
  const currentPolicy = bundle.currentPolicy
    ? definePolicy(bundle.currentPolicy.name, bundle.currentPolicy.rules)
    : NATURAL_POLICY;
  return {
    learnerId: asLearnerId(bundle.learnerId),
    orderedSealed,
    resolver,
    blueprint,
    currentPolicy,
    worlds: bundle.worlds,
    seedBase: bundle.seedBase,
  };
}

export function decide(bundle: AttemptBundle): { receipt: DecisionReceipt; summary: string } {
  const result = runDecisionPipeline(toInput(bundle));
  const r = result.receipt;
  const top = r.rankings[0];
  const lines = [
    `Learner ${r.learnerId}  ·  evidence: ${r.evidenceClass}`,
    `Attempts: ${r.sourceSealedDigests.length}  ·  twin fit: ${result.fidelity.status}`,
    `Fidelity gate: ${r.gateAllowed ? 'OPEN' : 'CLOSED'}`,
    `Decision: ${r.action}`,
    `  current : ${r.currentPolicyId}`,
    `  selected: ${r.selectedPolicyId} (${r.selectedPolicy.name})`,
    r.runnerUpPolicyId ? `  runnerUp: ${r.runnerUpPolicyId}` : '',
    r.gateAllowed
      ? `  worlds: ${r.worlds}  ·  switchP: ${r.switchProbability.toFixed(2)}  ·  Δutility: ${r.expectedUtilityDelta.toFixed(3)}`
      : '',
    top
      ? `  top utility: ${top.policyName} → U=${top.utility.toFixed(3)} (E[correct]=${top.correctMean.toFixed(2)})`
      : '',
    `Reasons: ${r.reasonCodes.join('; ')}`,
    `receiptDigest: ${r.receiptDigest}`,
  ].filter((l) => l !== '');
  return { receipt: r, summary: lines.join('\n') };
}

export function replay(receipt: DecisionReceipt, bundle: AttemptBundle): ReplayResult {
  return replayReceipt(receipt, toInput(bundle));
}

/**
 * Verify a deployed policy against a real retest. `priorBundle` is the evidence the
 * receipt was built from; `retest` is a single-attempt bundle taken under the
 * deployed policy.
 */
export function verify(
  receipt: DecisionReceipt,
  priorBundle: AttemptBundle,
  retest: AttemptBundle,
): { verification: VerificationReceipt; summary: string } {
  const priorSealed = priorBundle.ledgers.map((e, i) => reconstructLedger(e, i));
  const priorFeatures = priorSealed.map((s) => extractAttemptFeatures(s, resolver));
  const retestSealed = reconstructLedger(retest.ledgers[0] ?? [], 0);
  const v = verifyRetest({
    learnerId: asLearnerId(priorBundle.learnerId),
    priorReceipt: receipt,
    priorFeatures,
    retestSealed,
    resolver,
  });
  const chg = (m: string): string => {
    const c = v.changes.find((x) => x.metric === m);
    return c ? `${c.before.toFixed(2)}→${c.after.toFixed(2)}` : 'n/a';
  };
  const summary = [
    `Verdict: ${v.verdict}`,
    `  deployed policy: ${v.deployedPolicyId} (as expected: ${v.deployedAsExpected})`,
    `  observed: correct=${v.observedCorrect} completion=${(v.observedCompletion * 100).toFixed(0)}% within-prediction=${v.withinPrediction}`,
    `  completion ${chg('completionRate')} · correct ${chg('correct')} · unanswered ${chg('unanswered')}`,
    `Reasons: ${v.reasonCodes.join('; ')}`,
    `verificationDigest: ${v.verificationDigest}`,
  ].join('\n');
  return { verification: v, summary };
}
