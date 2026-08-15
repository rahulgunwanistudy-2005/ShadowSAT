# ShadowSAT

A **local-first behavioral digital-twin and counterfactual policy optimization engine** for
SAT-style timed practice.

Given how a real student actually behaves under timed practice, ShadowSAT fits an
uncertainty-aware behavioral twin from that student's own telemetry, simulates thousands of
seeded counterfactual futures under candidate test-taking policies, and makes a robust,
auditable decision to keep, change, or collect more evidence — then verifies it against the
student's next real attempt.

> It is **not** a chatbot, tutor, question generator, or official score predictor. The engine
> is the product; the UI is minimal instrumentation. See
> [docs/manifesto](docs/manifesto/ShadowSAT_Full_Manifesto.md) for the authoritative spec.

## Non-negotiable laws

- **Production/eval firewall.** `apps/*` and `packages/core`/`packages/contracts` may never
  import the synthetic evaluation plane (`packages/eval/truth`, oracle). Enforced by
  `tools/boundaries/import-firewall.test.ts` in CI.
- **The client is untrusted.** The browser emits only primitive events; correctness is derived
  by the trusted grader from immutable content. Timing uses monotonic elapsed ms.
- **Determinism.** No `Math.random`/wall-clock in the core (eslint-enforced). Canonical
  serialization + SHA-256 for every digest; seeded, replayable simulations.
- **Statistical honesty.** Abstain on sparse data (`COLLECT_MORE_EVIDENCE`); no causal or
  score-gain claims.

## Layout

```
packages/contracts   shared types, version model, evidence classes
packages/core        the engine (canonical · rng · hash · … telemetry/twin/sim/policy/receipt)
apps/                cli, web (minimal real attempt/instrumentation UI)
tools/boundaries     executable architecture laws (import firewall)
scripts/verify.mjs   one-command gate (pnpm verify)
docs/manifesto       authoritative spec
```

## Develop

```bash
pnpm install
pnpm verify   # format · lint · typecheck · import boundaries · tests (+ web build when present)
```

Build status by phase: see [`tasks/todo.md`](tasks/todo.md). Done: **Phase 0** (constitution &
reproducibility) and **Phase 1** (original 16-item micro-bank + trusted grader).
