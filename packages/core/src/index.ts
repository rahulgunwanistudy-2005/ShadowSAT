// Reproducibility primitives (Phase 0).
export { sha256Bytes, sha256Hex, bytesToHex, utf8 } from './hash/sha256.js';
export { canonicalize, type JsonValue } from './canonical/canonical.js';
export { digest } from './canonical/digest.js';
export { Rng, rngFromSeed } from './rng/rng.js';

// Trusted grading (Phase 1).
export { gradeQuestion, questionDigest } from './grading/grader.js';

// Ledger reconstruction & sealing (Phase 3).
export {
  reconstructAttempt,
  validateLedger,
  type QuestionResolver,
  type LedgerProblem,
  type ReconstructionResult,
  type ReconstructOptions,
} from './telemetry/reconstruct.js';
export { LedgerBuilder, type LedgerBuilderOptions } from './telemetry/ledger-builder.js';

// Feature engine (Phase 4).
export { extractAttemptFeatures } from './features/extract.js';
export { DEFAULT_FEATURE_CONFIG, type FeatureConfig } from './features/config.js';

// Real-student twin (Phase 5).
export { fitTwin } from './twin/fit.js';
export { DEFAULT_TWIN_CONFIG, type TwinConfig } from './twin/config.js';
export {
  betaQuantile,
  regularizedIncompleteBeta,
  normalQuantile,
  logGamma,
  meanVar,
} from './twin/stats.js';

// Prequential fidelity + abstention gate (Phase 6).
export { evaluateFidelity, policySearchGate } from './fidelity/evaluate.js';
export { DEFAULT_FIDELITY_CONFIG, type FidelityConfig } from './fidelity/config.js';

// Counterfactual simulator (Phase 7).
export { defineBlueprint } from './simulation/blueprint.js';
export { sampleWorld, type World, type WorldParams } from './simulation/world.js';
export { simulateModule, runSimulations, type SimulationRequest } from './simulation/simulate.js';
export { DEFAULT_SIM_CONFIG, type SimConfig } from './simulation/config.js';
export { definePolicy, NATURAL_POLICY } from './policy/policy.js';

// Policy DSL: validation + candidate generation (Phase 8).
export { validatePolicy, type PolicyProblem } from './policy/validate.js';
export {
  generateCandidates,
  DEFAULT_CANDIDATE_CONFIG,
  type CandidateConfig,
} from './policy/generate.js';

// Robust optimizer (Phase 9).
export { optimizePolicy, DEFAULT_OBJECTIVE, type OptimizeRequest } from './optimizer/optimize.js';

// Decision pipeline + immutable receipt + replay (Phase 10).
export {
  runDecisionPipeline,
  replayReceipt,
  type DecisionPipelineInput,
  type DecisionPipelineConfig,
  type DecisionPipelineResult,
  type ReplayResult,
} from './receipt/pipeline.js';

// Policy-aware retest verification (Phase 11).
export { verifyRetest, type VerifyRetestInput } from './verification/verify.js';
