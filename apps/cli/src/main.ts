#!/usr/bin/env tsx
import { readFileSync, writeFileSync } from 'node:fs';
import { CONTENT_MANIFEST, QUESTION_CLASSES } from '@shadowsat/content';
import type { DecisionReceipt } from '@shadowsat/contracts';
import type { AttemptBundle } from './bundle.js';
import { decide, replay, verify } from './engine.js';
import { makeDemoBundle, makeRetestBundle } from './demo.js';

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const USAGE = `shadowsat — ShadowSAT engine CLI

Commands:
  make-demo-bundle <out.json>            Write a runnable demo bundle from the content bank
  decide <bundle.json> [--out r.json]    Run the full pipeline; print the decision, optionally save the receipt
  replay-receipt <receipt.json> <bundle.json>   Recompute the receipt from evidence and verify the digest
  make-retest-bundle <receipt.json> <out.json>  Write a demo retest taken under the receipt's deployed policy
  verify-retest <receipt.json> <prior.json> <retest.json>   RETAIN/REVISE/REVOKE from the real retest
  content                                Print the content manifest summary
`;

function main(argv: readonly string[]): number {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case 'content': {
      console.log(`Content ${CONTENT_MANIFEST.contentVersion}: ${CONTENT_MANIFEST.count} items`);
      console.log(`Classes: ${QUESTION_CLASSES.join(', ')}`);
      console.log(`bankDigest: ${CONTENT_MANIFEST.bankDigest}`);
      return 0;
    }
    case 'make-demo-bundle': {
      const out = rest[0];
      if (!out) return usage('make-demo-bundle needs an output path');
      writeFileSync(out, JSON.stringify(makeDemoBundle(), null, 2));
      console.log(`Wrote demo bundle → ${out}`);
      return 0;
    }
    case 'decide': {
      const path = rest[0];
      if (!path) return usage('decide needs a bundle path');
      const { receipt, summary } = decide(readJson<AttemptBundle>(path));
      console.log(summary);
      const outIdx = rest.indexOf('--out');
      if (outIdx >= 0 && rest[outIdx + 1]) {
        writeFileSync(rest[outIdx + 1]!, JSON.stringify(receipt, null, 2));
        console.log(`\nReceipt saved → ${rest[outIdx + 1]}`);
      }
      return 0;
    }
    case 'replay-receipt': {
      const [receiptPath, bundlePath] = rest;
      if (!receiptPath || !bundlePath)
        return usage('replay-receipt needs <receipt.json> <bundle.json>');
      const result = replay(
        readJson<DecisionReceipt>(receiptPath),
        readJson<AttemptBundle>(bundlePath),
      );
      console.log(`expected:   ${result.expectedDigest}`);
      console.log(`recomputed: ${result.recomputedDigest}`);
      if (result.ok) {
        console.log('✓ receipt verified — digest regenerated from evidence');
        return 0;
      }
      console.log(`✗ MISMATCH — differs in: ${result.mismatches.join(', ') || '(digest only)'}`);
      return 1;
    }
    case 'make-retest-bundle': {
      const [receiptPath, out] = rest;
      if (!receiptPath || !out) return usage('make-retest-bundle needs <receipt.json> <out.json>');
      const receipt = readJson<DecisionReceipt>(receiptPath);
      writeFileSync(out, JSON.stringify(makeRetestBundle(receipt.selectedPolicyId), null, 2));
      console.log(`Wrote retest bundle (under ${receipt.selectedPolicyId}) → ${out}`);
      return 0;
    }
    case 'verify-retest': {
      const [receiptPath, priorPath, retestPath] = rest;
      if (!receiptPath || !priorPath || !retestPath)
        return usage('verify-retest needs <receipt.json> <prior.json> <retest.json>');
      const { summary } = verify(
        readJson<DecisionReceipt>(receiptPath),
        readJson<AttemptBundle>(priorPath),
        readJson<AttemptBundle>(retestPath),
      );
      console.log(summary);
      return 0;
    }
    default:
      return usage(cmd ? `unknown command: ${cmd}` : undefined);
  }
}

function usage(err?: string): number {
  if (err) console.error(`Error: ${err}\n`);
  console.error(USAGE);
  return err ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
