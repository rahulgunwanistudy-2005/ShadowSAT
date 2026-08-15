// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/*.tsbuildinfo',
      'apps/web/dist/**',
      'apps/web/public/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'no-console': 'off',
    },
  },
  // Determinism firewall: no wall-clock or Math.random in the deterministic engine core.
  {
    files: ['packages/core/**/*.ts'],
    ignores: ['packages/core/**/*.test.ts', 'packages/core/**/*.spec.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message:
            'Math.random is forbidden in the deterministic engine core. Use @shadowsat/core rng (deterministic PRNG) with an explicit seed.',
        },
        {
          object: 'Date',
          property: 'now',
          message:
            'Date.now is forbidden in the deterministic engine core. Wall-clock time must be injected as data, never read implicitly.',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'Do not read wall-clock time in the deterministic core; inject it.' },
      ],
    },
  },
);
