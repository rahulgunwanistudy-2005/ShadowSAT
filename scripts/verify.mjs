#!/usr/bin/env node
/**
 * One-command engine verification. Every child step must pass; any failure fails
 * the whole run. Steps are added phase by phase (see docs/manifesto §18). Steps
 * are gated by `when` so the command works before later packages/apps exist.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** @type {{ name: string, cmd: string, args: string[], when?: () => boolean }[]} */
const steps = [
  { name: 'format', cmd: 'pnpm', args: ['run', 'format'] },
  { name: 'lint', cmd: 'pnpm', args: ['run', 'lint'] },
  { name: 'typecheck', cmd: 'pnpm', args: ['run', 'typecheck'] },
  { name: 'import-boundaries', cmd: 'pnpm', args: ['run', 'boundaries'] },
  { name: 'tests', cmd: 'pnpm', args: ['run', 'test'] },
  {
    name: 'web-build',
    cmd: 'pnpm',
    args: ['run', 'build:web'],
    when: () => existsSync(resolve(repoRoot, 'apps/web/package.json')),
  },
  {
    // Requires `npx playwright install` (browser binaries). Opt-in so the gate
    // stays runnable everywhere; CI sets SHADOWSAT_E2E=1 after installing browsers.
    name: 'e2e',
    cmd: 'pnpm',
    args: ['run', 'e2e'],
    when: () => process.env.SHADOWSAT_E2E === '1',
  },
];

const only = process.argv[2]; // optional: run a single step by name
let failed = 0;

for (const step of steps) {
  if (only && step.name !== only) continue;
  if (step.when && !step.when()) {
    console.log(`\n– skip  ${step.name} (not present yet)`);
    continue;
  }
  console.log(`\n▶ ${step.name}: ${step.cmd} ${step.args.join(' ')}`);
  const res = spawnSync(step.cmd, step.args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    console.error(`✗ ${step.name} FAILED (exit ${res.status})`);
    failed += 1;
    break; // fail fast
  }
  console.log(`✓ ${step.name} passed`);
}

if (failed > 0) {
  console.error(`\nverify: FAILED`);
  process.exit(1);
}
console.log(`\nverify: OK`);
