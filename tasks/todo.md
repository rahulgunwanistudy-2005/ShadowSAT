## Task: ShadowSAT full engine build (phased)

## Goal: A local-first behavioral-twin + counterfactual SAT policy engine where a real learner's telemetry flows end-to-end to an auditable policy decision and retest, per the manifesto.

### Global constraints (see memory: shadowsat-hard-laws)

- Prod/eval firewall: `apps/*`, `packages/core`, `packages/contracts` MUST NOT import `packages/eval/truth` or oracle. CI-enforced.
- Client untrusted: primitive events only; correctness derived by trusted grader.
- Determinism: no Math.random in critical paths; canonical serialization + SHA-256; seeded sims.
- Statistical honesty: abstain on sparse data; no causal/score claims.

### Phase plan (0 → 19)

- [x] Phase 0 — constitution/repro: monorepo, strict TS, lint/format, PRNG, canonical serialize, SHA-256, versions, import-boundary CI, `pnpm verify` skeleton ✅ verify green (24 tests)
- [x] Phase 1 — original content micro-bank (16 items, 11 classes) + trusted grader ✅ golden digest locked
- [x] Phase 2 — minimal real attempt instrumentation shell (web) ✅ Vite+React runner emits primitive events → IndexedDB → twin/fidelity/receipt; verified end-to-end in browser (real attempt → EXPLORATORY twin → honest COLLECT_MORE_EVIDENCE → survives refresh)
- [x] Phase 3 — ledger + reconstruction/state machines + sealing ✅ deterministic seal, tamper guards, LedgerBuilder
- [x] Phase 4 — deterministic feature engine ✅ pure, digest-stable, missing≠zero
- [x] Phase 5 — real-student twin ✅ BB correctness+shrinkage, hierarchical log-time, gated associations, evidence ladder
- [x] Phase 6 — prequential fidelity + abstention ✅ prequential Brier/ECE/coverage, gate → COLLECT_MORE_EVIDENCE
- [x] Phase 7 — counterfactual simulator ✅ posterior worlds, deterministic timed-module SM, exact world count
- [x] Phase 8 — deployable policy DSL + candidate generator ✅ semantic validation + evidence-driven, deduped, bounded
- [x] Phase 9 — robust optimizer ✅ paired worlds, robust utility, KEEP/SWITCH/COLLECT with dual thresholds
- [x] Phase 10 — decision receipts + replay CLI ✅ content-addressed receipt, pnpm shadowsat replay-receipt regenerates digest
- [x] Phase 11 — policy-aware retest/verification ✅ RETAIN/REVISE/REVOKE/COLLECT, CLI closes loop end-to-end
- [x] Phase 12 — longitudinal state + migrations ✅ KV drivers (memory+IndexedDB), repository, migrations, export/import, corruption/delete
- [x] Phase 13 — isolated synthetic truth/oracle eval harness ✅ recovery + regret under known truth, firewalled
- [x] Phase 14 — baselines/ablations/sensitivity ✅ shrinkage ablation, robust≤naive regret, weight-sensitivity stability
- [x] Phase 15 — performance/local execution ✅ paired-world reuse (byte-identical), quantile ULP early-exit; suite 20s→6s; budget test
- [x] Phase 16 — privacy/security/failure hardening ✅ service-worker offline, import/corruption guards, Playwright e2e (attempt→twin→persist, offline, a11y)
- [x] Phase 17 — minimal judge UX polish ✅ 5 screens, direct engine numbers, honest evidence-language footer
- [x] Phase 18 — privacy-safe pilot mode ✅ explicit-action export/import of local learner bundle
- [x] Phase 19 — adversarial audit ✅ 17 vectors reviewed, README drift fixed, zero unresolved P0/P1 (docs/audit.md)

### Stack (confirmed)

pnpm monorepo · strict TS · Vitest + fast-check · apps/web = Vite + React + TS · apps/cli via tsx · IndexedDB · Web Worker · service worker · `pnpm verify` one-command gate.

### Review

(filled per phase)
