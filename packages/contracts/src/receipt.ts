import type { ContentVersion, LearnerId, Sha256Hex } from './brand.js';
import type { EvidenceClass } from './version.js';
import type { Policy } from './policy.js';
import type { DecisionAction, ObjectiveConfig, PolicyDistribution } from './decision.js';
import type { FidelityStatus } from './fidelity.js';
import type { UnsupportedDimension } from './twin.js';

/**
 * Immutable, content-addressed DECISION RECEIPT (§13). It binds every input digest
 * to the autonomous decision so a skeptic can replay it from persisted evidence and
 * regenerate the same hash. No hidden LLM rationale — only reason codes.
 */
export interface DecisionReceipt {
  readonly receiptVersion: number;
  readonly engineVersion: string;
  readonly learnerId: LearnerId;
  readonly evidenceClass: EvidenceClass;
  readonly contentVersion: ContentVersion;

  // Provenance digests.
  readonly sourceSealedDigests: readonly Sha256Hex[];
  readonly learnerEvidenceDigest: Sha256Hex;
  readonly blueprintDigest: Sha256Hex;
  readonly twinDigest: Sha256Hex;
  readonly fidelityDigest: Sha256Hex;
  readonly candidateSetDigest: Sha256Hex;
  readonly featureConfigDigest: Sha256Hex;
  readonly twinConfigDigest: Sha256Hex;
  readonly fidelityConfigDigest: Sha256Hex;
  readonly candidateConfigDigest: Sha256Hex;
  readonly simConfigDigest: Sha256Hex;
  readonly objective: ObjectiveConfig;

  // Simulation provenance.
  readonly worlds: number;
  readonly seedBase: string;

  // Decision.
  readonly fidelityStatus: FidelityStatus;
  readonly gateAllowed: boolean;
  readonly action: DecisionAction;
  readonly currentPolicyId: string;
  readonly selectedPolicyId: string;
  readonly runnerUpPolicyId?: string;
  /** The actual deployable policy the runner should enact. */
  readonly selectedPolicy: Policy;
  readonly rankings: readonly PolicyDistribution[];
  readonly switchProbability: number;
  readonly expectedUtilityDelta: number;
  readonly reasonCodes: readonly string[];
  readonly unsupportedDimensions: readonly UnsupportedDimension[];

  readonly receiptDigest: Sha256Hex;
}
