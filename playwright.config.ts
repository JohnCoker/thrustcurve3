import { defineConfig, devices } from '@playwright/test';
import path from 'path';

/** Wide enough for the large desktop layout, with every column and the sidebar showing. */
const desktopViewport = { width: 1233, height: 872 };

/** Tests that add records to the database, which run on their own, after the browsers' tests. */
const ChangesData = /@changes-data/;

/** The browsers every test runs in, except those that change data. */
const browsers = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: desktopViewport } },
  { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: desktopViewport } },
  { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  { name: 'mobile-safari', use: { ...devices['iPhone 15'] } },
].map(project => ({ ...project, grepInvert: ChangesData }));

/**
 * Playwright config for ThrustCurve E2E tests.
 * Start the server with `bin/www-test` before running: npm run test:e2e
 */
export default defineConfig({
  // On a Mac, use the user browser cache so Cursor's sandbox can find Chromium.
  // Linux CI installs browsers into Playwright's default cache.
  env:
    process.platform === 'darwin' && !process.env.CI && process.env.HOME
      ? { PLAYWRIGHT_BROWSERS_PATH: path.join(process.env.HOME, 'Library/Caches/ms-playwright') }
      : undefined,
  testDir: './spec/web',
  globalSetup: './spec/web/uncaught.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    // allowed only in offline.spec.ts, since pages it requests would not go through the other tests' routes
    serviceWorkers: 'block',
  },
  projects: [
    ...browsers,
    // after the others, since the records these add would show on the pages the others check
    {
      name: 'changes-data',
      use: { ...devices['Desktop Chrome'], viewport: desktopViewport },
      grep: ChangesData,
      workers: 1,
      dependencies: browsers.map(project => project.name),
    },
    // alone and one at a time, since requests that share a load of the motor caches all fail if it does
    {
      name: 'failures',
      use: { ...devices['Desktop Chrome'], viewport: desktopViewport },
      grep: /@failures/,
      workers: 1,
      dependencies: [...browsers.map(project => project.name), 'changes-data'],
    },
  ],
});
