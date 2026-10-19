import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: 'list'
});
