import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const PORT = 4321;

/** Another copy of the site to test instead, such as the live one: SITE_URL=https://… npm test */
const { SITE_URL } = process.env;

const REFRESH = /refresh\.spec\.js/;
const browser = (name, device) => ({ name, testIgnore: REFRESH, use: devices[device] });

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: ci,
  // One more go on CI, recorded. A test that needed it is reported as flaky, not as passed.
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: SITE_URL ?? `http://localhost:${PORT}/`,
    locale: 'en-US',
    timezoneId: 'UTC',
    // Straight to the result. Tests of the spin itself turn motion back on.
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    browser('desktop-chrome', 'Desktop Chrome'),
    browser('mobile-chrome', 'Pixel 7'),
    browser('desktop-safari', 'Desktop Safari'),
    browser('mobile-safari', 'iPhone 15'),
    { name: 'refresh', testMatch: REFRESH },
  ],
  webServer: SITE_URL
    ? undefined
    : {
        command: `node tests/server.js ${PORT}`,
        url: `http://localhost:${PORT}/`,
        reuseExistingServer: false,
      },
});
