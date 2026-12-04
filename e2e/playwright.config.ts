import { defineConfig } from '@playwright/test';

// TARGET=demo (default): runs against demo/cafe.html, no server needed.
// TARGET=app: runs against the real app, see tests/README.md for the env vars.
export default defineConfig({
  testDir: './tests',
  testIgnore: process.env.TARGET === 'app' ? ['**/failover/**'] : [],
  timeout: 60_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'test-report' }]],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
