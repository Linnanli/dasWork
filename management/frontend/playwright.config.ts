import { defineConfig, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';

process.env.MANAGEMENT_TEST_RUN_ID ??= randomUUID().slice(0, 8);
const junitOutput = process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? 'test-results/playwright.xml';

export default defineConfig({
  testDir: './tests',
  globalTeardown: './tests/fixtures/cleanup.ts',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: 'test-results/playwright',
  // Sensitive native form inputs must not enter HTML reporter API-step metadata.
  reporter:
    process.env.MANAGEMENT_NATIVE_BROWSER === 'true'
      ? [['list'], ['junit', { outputFile: junitOutput }]]
      : [
          ['list'],
          ['html', { outputFolder: 'playwright-report', open: 'never' }],
          ['junit', { outputFile: junitOutput }]
        ],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 960 },
    // Login and one-time credentials must never enter trace/network/video artifacts.
    trace: 'off',
    screenshot: 'off',
    video: 'off'
  },
  projects: [
    { name: 'api', testMatch: /api\/.*\.spec\.ts/ },
    { name: 'chromium', testMatch: /e2e\/.*\.spec\.ts/ }
  ]
});
