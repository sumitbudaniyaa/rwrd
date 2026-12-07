import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'Mobile Customer (375px)',
      testMatch: /.*(customer-flow|accessibility)\.spec\.ts/,
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 375, height: 812 },
      },
    },
    {
      name: 'Desktop Admin & Portal',
      testMatch: /.*(admin-flow|portal-flow)\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @tiptable/customer preview --port 4100 --strictPort',
      url: 'http://localhost:4100',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @tiptable/admin preview --port 4101 --strictPort',
      url: 'http://localhost:4101',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @tiptable/portal preview --port 4102 --strictPort',
      url: 'http://localhost:4102',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @tiptable/landing preview --port 4103 --strictPort',
      url: 'http://localhost:4103',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
