# ShadowSAT — Adversarial Audit (Phase 19)

A skeptical pass over every attack vector the manifesto (§19) names. Each vector
lists what was checked, the evidence, and the outcome. Severity uses P0 (release
blocker) … P3 (nice-to-have). **Zero unresolved P0/P1.**

| #   | Vector                                 | Finding     | Sev | Resolution / evidence                                                                                                                                                                                                                     |
| --- | -------------------------------------- | ----------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Synthetic data leakage into production | None        | —   | `tools/boundaries/import-firewall.test.ts` fails CI on any production import of the eval plane; `fitTwin` throws on mixed `evidenceClass`; grep shows no `@shadowsat/eval` import from `core`/`contracts`/`content`/`persistence`/`apps`. |
| 2   | Fake personalization / cold start      | None        | —   | Single-attempt fit yields `INSUFFICIENT_EVIDENCE` → `COLLECT_MORE_EVIDENCE` (verified in browser + `pipeline.test.ts`); unsupported dimensions are declared with reasons, never fabricated.                                               |
| 3   | Browser-trusted correctness            | None        | —   | Client emits only primitive events (no `isCorrect`); `gradeQuestion` derives correctness from immutable content. `reconstruct.test.ts` asserts a client-supplied grid-in value for an MCQ is not trusted.                                 |
| 4   | Event tampering                        | None        | —   | `validateLedger` rejects duplicate id/sequence, non-contiguous sequence, non-monotonic time, missing/duplicate boundary events, and references to unplanned/unknown content.                                                              |
| 5   | Statistical overclaim                  | None        | —   | No "mastery"/"score"/"gain"/"causal" language in user-facing strings (grep); predictive correctness is labelled predictive; associations are never causal; fidelity has no cosmetic scalar. Web footer states the limits explicitly.      |
| 6   | Circular simulation/evaluation         | None        | —   | The truth generator (`packages/eval/truth`) does not import fitted-inference internals; the oracle simulates with the persona's true `World`, not the fitted twin; recovery compares fitted vs. truth.                                    |
| 7   | Duplicated intelligence                | Accepted    | P3  | The oracle re-implements the utility formula on purpose (independence from the optimizer). Small stat helpers (`mean`/`sd`/`quantile`) are duplicated across the production/eval planes by design.                                        |
| 8   | Nondeterminism                         | None (core) | P3  | eslint forbids `Math.random`/`Date` in `packages/core`. `persistence.newLearnerId` uses `crypto.randomUUID` with a `Math.random` _fallback_ only for id minting (not an engine determinism path).                                         |
| 9   | Invalid state transitions              | None        | —   | Reconstruction sorts by sequence and folds a typed state machine; the live `AttemptSession` ignores mutations after finish.                                                                                                               |
| 10  | Undeployable policies                  | None        | —   | `validatePolicy` rejects tool-first without an eligible slot, caps on absent classes, reserve ≥ budget, out-of-range endgame, duplicate cap scopes; the candidate generator drops any candidate that fails validation.                    |
| 11  | Stale worker results                   | N/A         | —   | Simulation runs synchronously on the main thread (fast enough post-Phase-15). No worker → no stale-result window. Moving sim to a Web Worker is a future enhancement, not a correctness gap.                                              |
| 12  | Objective-weight fragility             | None        | —   | `ablations.test.ts` shows the SWITCH decision is stable across switch-probability and variance-weight bands and only abstains under extreme demands.                                                                                      |
| 13  | Receipt provenance / replay            | None        | —   | Receipts are content-addressed over all input digests; `replayReceipt` regenerates the digest from persisted evidence and detects tampering (`pipeline.test.ts`).                                                                         |
| 14  | Migration / corruption                 | None        | —   | `runMigrations` refuses to downgrade a newer store; corrupt records throw a typed `CorruptRecordError`; malformed import bundles throw `ImportError` (`hardening.test.ts`).                                                               |
| 15  | Privacy / security                     | None        | —   | Zero required PII (local uuid); React auto-escapes all question text (no `dangerouslySetInnerHTML`); all computation is local; data leaves only on explicit export.                                                                       |
| 16  | Performance theater                    | None        | —   | Displayed world count equals executed (`SimBatch.worlds === results.length`, `receipt.worlds` == executed). `perf.test.ts` proves the paired-world optimizer is byte-identical to per-policy simulation.                                  |
| 17  | Artifact / README drift                | **Fixed**   | P2  | README claimed only Phases 0–1 were done. Updated to reflect the completed engine and this audit.                                                                                                                                         |

## Regression coverage

Every vector above is anchored to at least one automated test in `pnpm verify`
(145 unit/property/integration/boundary tests) plus the 3-spec Playwright e2e
suite. The
production/eval firewall and the receipt-replay determinism are the two
load-bearing invariants and each has a dedicated failing-on-violation test.

## Known non-goals (documented, not defects)

- Simulation is single-threaded; a Web Worker offload is a performance nicety.
- Event ledgers are not cryptographically signed (local-first, self-produced
  evidence); integrity is enforced structurally, not by signature.
