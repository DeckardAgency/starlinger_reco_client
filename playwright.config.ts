import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke tests for the webshop. They need no backend: every API call is answered in the
 * browser by the routes in e2e/support/mock-api.ts.
 *
 * Set PLAYWRIGHT_CHANNEL=chrome to run against the locally installed Chrome instead of
 * the Chromium build that `npx playwright install chromium` downloads.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 1 : undefined,
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list']
  ],

  use: {
    baseURL: 'http://localhost:4200',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env['PLAYWRIGHT_CHANNEL'] }
    }
  ],

  // Starts the dev server, or reuses one that already runs on port 4200.
  webServer: {
    command: 'npm run start',
    url: 'http://localhost:4200',
    reuseExistingServer: !process.env['CI'],
    timeout: 120000
  }
});
