// TEST/EVALUATION PLANE. Never imported by apps/* or packages/core|contracts
// (enforced by tools/boundaries/import-firewall.test.ts). Synthetic artifacts are
// tagged `synthetic-engineering-evaluation` and must never be a learner's product state.
export {
  definePersona,
  personaParams,
  personaWorld,
  samplePersona,
  type TruthPersona,
} from './truth/persona.js';
export { synthesizeAttempt, synthesizeHistory, type SynthOptions } from './truth/synthesize.js';
export {
  oracleEvaluate,
  oracleRank,
  policyRegret,
  type OracleResult,
  type OracleRequest,
} from './oracle/oracle.js';
export {
  correctnessRecovery,
  type RecoveryReport,
  type ClassRecovery,
} from './metrics/recovery.js';
export { alwaysNatural, highestMeanPolicy } from './baselines/baselines.js';
export { fitTwinFrom, fitAndDecide, type DecideResult } from './harness.js';
