import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const PORT = 4321;

/**
 * Another copy of the site to test instead: a live one (SITE_URL=https://… npm test), or an older checkout
 * (SITE_ROOT=… npm test). Without either it is the files that would be deployed.
 */
const { SITE_URL, SITE_ROOT } = process.env;

const REFRESH = /refresh\.spec\.js/;
// One pixel per CSS pixel. The devices' own two or three make WebKit, which draws in software here, paint
// up to nine times as many. No test compares pixels, and layouts and touch are the device's either way. The
// layout tests alone go back to the device's own density (nativeDensity below), as CSS can depend on it.
const browser = (name, device) => ({
  name,
  testIgnore: REFRESH,
  use: { ...devices[device], deviceScaleFactor: 1 },
  metadata: { nativeDensity: devices[device].deviceScaleFactor },
});

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: ci,
  // One more go on CI, recorded. A test that needed it is reported as flaky, not as passed.
  retries: ci ? 1 : 0,
  // Every core of CI's machine: left to itself Playwright uses half of them.
  workers: ci ? '100%' : undefined,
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
        command: `${SITE_ROOT ? '' : 'npm run site && '}node tests/server.js ${PORT} ${SITE_ROOT ?? '_site'}`,
        url: `http://localhost:${PORT}/`,
        reuseExistingServer: false,
      },
});
