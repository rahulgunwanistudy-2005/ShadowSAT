import { describe, it, expect } from 'vitest';
import { makeDemoBundle, makeRetestBundle } from './demo.js';
import { decide, replay, verify } from './engine.js';

describe('CLI engine (Phase 10 exit criterion)', () => {
  const bundle = makeDemoBundle();

  it('decides from a real-shaped demo bundle and produces a receipt', () => {
    const { receipt, summary } = decide(bundle);
    expect(summary).toContain('Decision:');
    expect(receipt.receiptDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.sourceSealedDigests.length).toBe(5);
  });

  it('replay-receipt regenerates the same digest from evidence', () => {
    const { receipt } = decide(bundle);
    const result = replay(receipt, bundle);
    expect(result.ok).toBe(true);
    expect(result.recomputedDigest).toBe(receipt.receiptDigest);
  });

  it('replay detects a tampered bundle', () => {
    const { receipt } = decide(bundle);
    const tampered = { ...bundle, ledgers: bundle.ledgers.slice(0, 3) };
    expect(replay(receipt, tampered).ok).toBe(false);
  });

  it('closes the loop: verify-retest returns a verdict from a real retest', () => {
    const { receipt } = decide(bundle);
    const retest = makeRetestBundle(receipt.selectedPolicyId);
    const { verification } = verify(receipt, bundle, retest);
    expect(['RETAIN_POLICY', 'REVISE_POLICY', 'REVOKE_POLICY', 'COLLECT_MORE_EVIDENCE']).toContain(
      verification.verdict,
    );
    expect(verification.deployedAsExpected).toBe(true);
    expect(verification.verificationDigest).toMatch(/^[0-9a-f]{64}$/);
  });
});
