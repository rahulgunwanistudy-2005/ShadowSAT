// Reproducibility primitives (Phase 0).
export { sha256Bytes, sha256Hex, bytesToHex, utf8 } from './hash/sha256.js';
export { canonicalize, type JsonValue } from './canonical/canonical.js';
export { digest } from './canonical/digest.js';
export { Rng, rngFromSeed } from './rng/rng.js';

// Trusted grading (Phase 1).
export { gradeQuestion, questionDigest } from './grading/grader.js';
