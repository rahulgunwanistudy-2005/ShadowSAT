import {
  asAttemptId,
  asSessionId,
  type DecisionReceipt,
  type FidelityReport,
  type LearnerId,
  type PolicyDecision,
  type ProvidedAnswer,
  type Question,
  type SealedAttempt,
  type ShadowEvent,
  type TwinSnapshot,
  type VerificationReceipt,
} from '@shadowsat/contracts';
import { CONTENT_VERSION, getQuestion } from '@shadowsat/content';
import {
  extractAttemptFeatures,
  LedgerBuilder,
  NATURAL_POLICY,
  reconstructAttempt,
  runDecisionPipeline,
  verifyRetest,
} from '@shadowsat/core';
import type { LearnerRepository } from '@shadowsat/persistence';
import { BASELINE_MODULE, BASELINE_QUESTION_IDS, resolver } from './module.js';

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

/* --------------------------------------------------------------------------
   DEMO MODE — a labeled, automated judge walkthrough. It DRIVES the real
   attempt runner (real primitive events → real reconstruction → real fit), it
   does NOT inject synthetic parameters into the twin. A demo learner is fresh
   and separate from any real learner's state.
   -------------------------------------------------------------------------- */

function demoAnswer(q: Question, correct: boolean): ProvidedAnswer {
  if (q.kind === 'mcq') {
    if (correct) return { kind: 'mcq', choiceId: q.answerKey.correctChoiceId };
    const wrong = q.choices.find((c) => c.id !== q.answerKey.correctChoiceId)!;
    return { kind: 'mcq', choiceId: wrong.id };
  }
  return { kind: 'grid-in', value: correct ? q.answerKey.acceptable[0]! : '0' };
}

async function demoAttempt(
  repo: LearnerRepository,
  learnerId: LearnerId,
  idx: number,
  deployedPolicyId: string | undefined,
): Promise<void> {
  const attemptId = asAttemptId(`${learnerId as string}-demo-${idx}`);
  const b = new LedgerBuilder({
    attemptId,
    sessionId: asSessionId(attemptId as string),
    learnerId,
    moduleId: 'baseline',
    contentVersion: CONTENT_VERSION,
    plannedQuestionIds: BASELINE_QUESTION_IDS,
    ...(deployedPolicyId ? { deployedPolicyId } : {}),
  });
  for (let pos = 0; pos < BASELINE_QUESTION_IDS.length; pos++) {
    const q = getQuestion(BASELINE_QUESTION_IDS[pos]!)!;
    // A consistent-but-noisy learner: strong on math, weaker on reading-writing.
    const base = q.section === 'math' ? 0.82 : 0.4;
    const correct = ((idx * 7 + pos * 3) % 10) / 10 < base;
    const ans = demoAnswer(q, correct);
    b.present(q.questionId)
      .wait(q.section === 'math' ? 26_000 + pos * 800 : 48_000)
      .select(q.questionId, ans)
      .submitQuestion(q.questionId, ans);
  }
  const events = b.submitAttempt('completed');
  await repo.appendEvents(learnerId, attemptId, events);
  await sealAndStore(repo, learnerId, events);
}

export interface DemoProgress {
  step: string;
  index: number;
  total: number;
}

/** Run a full loop: several baseline attempts → decision → policy-aware retest → verify. */
export async function runDemo(
  repo: LearnerRepository,
  learnerId: LearnerId,
  attempts: number,
  onProgress: (p: DemoProgress) => void,
): Promise<void> {
  const total = attempts + 2;
  for (let i = 0; i < attempts; i++) {
    onProgress({ step: `Taking baseline attempt ${i + 1}`, index: i, total });
    await demoAttempt(repo, learnerId, i, undefined);
  }
  onProgress({ step: 'Fitting twin & selecting policy', index: attempts, total });
  const analysis = await analyze(repo, learnerId);

  onProgress({ step: 'Taking a policy-aware retest', index: attempts + 1, total });
  const deployedId =
    analysis.receipt.selectedPolicy.rules.length > 0
      ? analysis.receipt.selectedPolicy.policyId
      : undefined;
  await demoAttempt(repo, learnerId, attempts, deployedId);
  await analyze(repo, learnerId);
  await tryVerifyRetest(repo, learnerId);
  onProgress({ step: 'Done', index: total, total });
}
