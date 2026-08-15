import {
  ENGINE_VERSION,
  EVIDENCE_CLASS,
  type AttemptFeatures,
  type DecisionReceipt,
  type FidelityReport,
  type LearnerId,
  type ModuleBlueprint,
  type ObjectiveConfig,
  type Policy,
  type PolicyDecision,
  type PolicyDistribution,
  type SealedAttempt,
  type Sha256Hex,
  type TwinSnapshot,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { extractAttemptFeatures } from '../features/extract.js';
import { DEFAULT_FEATURE_CONFIG, type FeatureConfig } from '../features/config.js';
import { fitTwin } from '../twin/fit.js';
import { DEFAULT_TWIN_CONFIG, type TwinConfig } from '../twin/config.js';
import { evaluateFidelity, policySearchGate } from '../fidelity/evaluate.js';
import { DEFAULT_FIDELITY_CONFIG, type FidelityConfig } from '../fidelity/config.js';
import {
  generateCandidates,
  DEFAULT_CANDIDATE_CONFIG,
  type CandidateConfig,
} from '../policy/generate.js';
import { optimizePolicy, DEFAULT_OBJECTIVE } from '../optimizer/optimize.js';
import { DEFAULT_SIM_CONFIG, type SimConfig } from '../simulation/config.js';
import type { QuestionResolver } from '../telemetry/reconstruct.js';

const RECEIPT_VERSION = 1;

export interface DecisionPipelineConfig {
  readonly featureConfig?: FeatureConfig;
  readonly twinConfig?: TwinConfig;
  readonly fidelityConfig?: FidelityConfig;
  readonly candidateConfig?: CandidateConfig;
  readonly simConfig?: SimConfig;
  readonly objective?: ObjectiveConfig;
}

export interface DecisionPipelineInput extends DecisionPipelineConfig {
  readonly learnerId: LearnerId;
  /** Chronologically ordered sealed attempts (real evidence). */
  readonly orderedSealed: readonly SealedAttempt[];
  readonly resolver: QuestionResolver;
  readonly blueprint: ModuleBlueprint;
  readonly currentPolicy: Policy;
  readonly worlds: number;
  readonly seedBase: string;
}

export interface DecisionPipelineResult {
  readonly receipt: DecisionReceipt;
  readonly features: readonly AttemptFeatures[];
  readonly twin: TwinSnapshot;
  readonly fidelity: FidelityReport;
  /** Present only when the fidelity gate allowed policy search. */
  readonly decision?: PolicyDecision;
}

function dedupePolicies(policies: readonly Policy[]): Policy[] {
  const seen = new Set<string>();
  const out: Policy[] = [];
  for (const p of policies) {
    if (seen.has(p.policyId)) continue;
    seen.add(p.policyId);
    out.push(p);
  }
  return out;
}

/**
 * Run the full engine pipeline on real sealed evidence: features → twin →
 * prequential fidelity → (gated) candidates → robust optimization → immutable
 * receipt. Fully deterministic given the inputs and configs.
 */
export function runDecisionPipeline(input: DecisionPipelineInput): DecisionPipelineResult {
  const featureConfig = input.featureConfig ?? DEFAULT_FEATURE_CONFIG;
  const twinConfig = input.twinConfig ?? DEFAULT_TWIN_CONFIG;
  const fidelityConfig = input.fidelityConfig ?? DEFAULT_FIDELITY_CONFIG;
  const candidateConfig = input.candidateConfig ?? DEFAULT_CANDIDATE_CONFIG;
  const simConfig = input.simConfig ?? DEFAULT_SIM_CONFIG;
  const objective = input.objective ?? DEFAULT_OBJECTIVE;

  const features = input.orderedSealed.map((s) =>
    extractAttemptFeatures(s, input.resolver, featureConfig),
  );
  const twin = fitTwin(input.learnerId, features, twinConfig);
  const fidelity = evaluateFidelity(input.learnerId, features, fidelityConfig, twinConfig);
  const gate = policySearchGate(fidelity);

  const contentVersion = input.orderedSealed[0]?.contentVersion ?? twin.responseTimeByClass[0]?.key;
  const evidenceClass = features[0]?.evidenceClass ?? EVIDENCE_CLASS.observed;

  let decision: PolicyDecision | undefined;
  let candidates: Policy[] = [input.currentPolicy];
  let action: DecisionReceipt['action'] = 'COLLECT_MORE_EVIDENCE';
  let selectedPolicy: Policy = input.currentPolicy;
  let rankings: readonly PolicyDistribution[] = [];
  let switchProbability = 0;
  let expectedUtilityDelta = 0;
  let reasonCodes: readonly string[] = [gate.reason];
  let runnerUpPolicyId: string | undefined;
  let worldsExecuted = 0;

  if (gate.allowed) {
    candidates = dedupePolicies([
      ...generateCandidates(twin, input.blueprint, candidateConfig),
      input.currentPolicy,
    ]);
    decision = optimizePolicy(
      twin,
      input.blueprint,
      candidates,
      input.currentPolicy,
      { worlds: input.worlds, seedBase: input.seedBase },
      objective,
      simConfig,
    );
    action = decision.action;
    selectedPolicy =
      candidates.find((p) => p.policyId === decision!.selectedPolicyId) ?? input.currentPolicy;
    rankings = decision.rankings;
    switchProbability = decision.switchProbability;
    expectedUtilityDelta = decision.expectedUtilityDelta;
    reasonCodes = decision.reasonCodes;
    runnerUpPolicyId = decision.runnerUpPolicyId;
    worldsExecuted = input.worlds;
  }

  const sourceSealedDigests = input.orderedSealed.map((s) => s.sealedDigest);
  const candidateSetDigest = digest([...candidates].map((c) => c.policyDigest).sort());

  const withoutDigest = {
    receiptVersion: RECEIPT_VERSION,
    engineVersion: ENGINE_VERSION,
    learnerId: input.learnerId,
    evidenceClass,
    contentVersion: contentVersion as DecisionReceipt['contentVersion'],
    sourceSealedDigests,
    learnerEvidenceDigest: digest(sourceSealedDigests),
    blueprintDigest: input.blueprint.blueprintDigest,
    twinDigest: twin.twinDigest,
    fidelityDigest: fidelity.fidelityDigest,
    candidateSetDigest,
    featureConfigDigest: digest(featureConfig),
    twinConfigDigest: digest(twinConfig),
    fidelityConfigDigest: digest(fidelityConfig),
    candidateConfigDigest: digest(candidateConfig),
    simConfigDigest: digest(simConfig),
    objective,
    worlds: worldsExecuted,
    seedBase: input.seedBase,
    fidelityStatus: fidelity.status,
    gateAllowed: gate.allowed,
    action,
    currentPolicyId: input.currentPolicy.policyId,
    selectedPolicyId: selectedPolicy.policyId,
    ...(runnerUpPolicyId !== undefined ? { runnerUpPolicyId } : {}),
    selectedPolicy,
    rankings,
    switchProbability,
    expectedUtilityDelta,
    reasonCodes,
    unsupportedDimensions: twin.unsupportedDimensions,
  } satisfies Omit<DecisionReceipt, 'receiptDigest'>;

  const receipt: DecisionReceipt = { ...withoutDigest, receiptDigest: digest(withoutDigest) };
  return { receipt, features, twin, fidelity, ...(decision ? { decision } : {}) };
}

export interface ReplayResult {
  readonly ok: boolean;
  readonly expectedDigest: Sha256Hex;
  readonly recomputedDigest: Sha256Hex;
  readonly mismatches: readonly string[];
}

/**
 * Replay a receipt from the same persisted evidence + configs and verify the
 * regenerated digest matches. This is the audit primitive behind the CLI's
 * `replay-receipt`.
 */
export function replayReceipt(
  receipt: DecisionReceipt,
  input: DecisionPipelineInput,
): ReplayResult {
  const { receipt: recomputed } = runDecisionPipeline(input);
  const mismatches: string[] = [];
  const check = (name: string, a: unknown, b: unknown): void => {
    if (digest(a) !== digest(b)) mismatches.push(name);
  };
  check('twinDigest', recomputed.twinDigest, receipt.twinDigest);
  check('fidelityDigest', recomputed.fidelityDigest, receipt.fidelityDigest);
  check('action', recomputed.action, receipt.action);
  check('selectedPolicyId', recomputed.selectedPolicyId, receipt.selectedPolicyId);
  check('learnerEvidenceDigest', recomputed.learnerEvidenceDigest, receipt.learnerEvidenceDigest);

  return {
    ok: recomputed.receiptDigest === receipt.receiptDigest,
    expectedDigest: receipt.receiptDigest,
    recomputedDigest: recomputed.receiptDigest,
    mismatches,
  };
}
