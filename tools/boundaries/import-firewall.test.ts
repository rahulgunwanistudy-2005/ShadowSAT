import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PRODUCTION / EVAL FIREWALL (executable architecture law).
 *
 * Production code must never import the synthetic evaluation plane. If it could,
 * hidden persona truth or oracle labels could leak into a real learner's twin or
 * a production policy decision — the single most important invariant in the spec.
 *
 * This test walks every production source file and fails on any import/export
 * specifier that reaches into the eval plane.
 */

const repoRoot = resolve(fileURLToPath(import.meta.url), '../../..');

const PRODUCTION_ROOTS = [
  'packages/contracts',
  'packages/core',
  'packages/content',
  'packages/persistence',
  'apps/cli',
  'apps/web',
];

/** A module specifier is forbidden in production if it targets the eval plane. */
export function isForbiddenSpecifier(spec: string): boolean {
  if (spec === '@shadowsat/eval') return true;
  if (spec.startsWith('@shadowsat/eval/')) return true;
  // Relative or absolute reaches into packages/eval, incl. its truth/oracle dirs.
  const normalized = spec.replace(/\\/g, '/');
  if (/(^|\/)packages\/eval(\/|$)/.test(normalized)) return true;
  if (/(^|\/)eval\/(truth|oracle)(\/|$)/.test(normalized)) return true;
  return false;
}

const IMPORT_RE =
  /(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function extractSpecifiers(source: string): string[] {
  const specs: string[] = [];
  for (const m of source.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (spec) specs.push(spec);
  }
  return specs;
}

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'build') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry)) {
      yield full;
    }
  }
}

describe('production/eval import firewall', () => {
  it('the forbidden-specifier matcher works (self-check)', () => {
    expect(isForbiddenSpecifier('@shadowsat/eval')).toBe(true);
    expect(isForbiddenSpecifier('@shadowsat/eval/truth')).toBe(true);
    expect(isForbiddenSpecifier('../../eval/truth/persona.js')).toBe(true);
    expect(isForbiddenSpecifier('../../../packages/eval/oracle/x.js')).toBe(true);
    expect(isForbiddenSpecifier('@shadowsat/core')).toBe(false);
    expect(isForbiddenSpecifier('./twin/fit.js')).toBe(false);
    expect(isForbiddenSpecifier('vitest')).toBe(false);
  });

  it('no production source imports the eval plane', () => {
    const violations: string[] = [];
    for (const root of PRODUCTION_ROOTS) {
      const abs = join(repoRoot, root);
      for (const file of walk(abs)) {
        const source = readFileSync(file, 'utf8');
        for (const spec of extractSpecifiers(source)) {
          if (isForbiddenSpecifier(spec)) {
            violations.push(`${file.replace(repoRoot + sep, '')} imports "${spec}"`);
          }
        }
      }
    }
    expect(violations, `Firewall breach:\n${violations.join('\n')}`).toEqual([]);
  });
});
