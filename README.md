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
packages/core        the engine (canonical · rng · hash · grading · telemetry · features ·
                     twin · fidelity · simulation · policy · optimizer · receipt · verification)
packages/content     original SAT-style micro-bank + trusted grader inputs
packages/persistence offline store (IndexedDB / in-memory) + migrations
packages/eval        TEST-ONLY synthetic truth / oracle / recovery / regret (firewalled)
apps/                cli (fit / decide / replay / verify), web (minimal real attempt UI)
tools/boundaries     executable architecture laws (import firewall)
e2e/                 Playwright real-attempt / offline / a11y specs
scripts/verify.mjs   one-command gate (pnpm verify)
docs/manifesto       authoritative spec
```

## Develop

```bash
pnpm install
pnpm verify   # format · lint · typecheck · import boundaries · tests · web build
```

Run the app:

```bash
pnpm --filter @shadowsat/web dev     # http://localhost:5173
```

Drive the loop from the CLI (real content):

```bash
pnpm --filter @shadowsat/cli exec tsx src/main.ts make-demo-bundle b.json
pnpm --filter @shadowsat/cli exec tsx src/main.ts decide b.json --out r.json
pnpm --filter @shadowsat/cli exec tsx src/main.ts replay-receipt r.json b.json   # regenerates the digest
```

End-to-end Playwright flow (needs browsers): `npx playwright install && SHADOWSAT_E2E=1 pnpm verify`.

## Build status

All phases **0–19 complete** — see [`tasks/todo.md`](tasks/todo.md) and the phase-by-phase git
history. The full loop (real attempt → twin → fidelity gate → counterfactual simulation → robust
decision → immutable receipt → policy-aware retest → verify) runs both in the browser and via the
CLI, offline, with zero required PII. Adversarial audit: [`docs/audit.md`](docs/audit.md).
