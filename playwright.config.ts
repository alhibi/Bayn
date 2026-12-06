import { defineConfig, devices } from '@playwright/test';

// The legacy two-person acceptance suite still exercises the React UI. Point
// BASE_URL at a running Worker (local :8787 or a Preview URL); it is not part
// of the default npm scripts because it needs a browser and a realtime-enabled
// environment for the live-presence assertions.
const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8787';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 300_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 20_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 430, height: 932 } },
    },
  ],
});
