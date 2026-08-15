import { defineConfig, devices } from '@playwright/test';

/**
 * E2E config. Boots the web dev server and drives the real attempt → twin →
 * receipt → retest flow in a real browser. Gated behind SHADOWSAT_E2E in
 * `pnpm verify` because it requires `npx playwright install` (browser binaries).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  reporter: 'line',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm --filter @shadowsat/web dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
