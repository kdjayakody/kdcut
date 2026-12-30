import { defineConfig, devices } from '@playwright/test'

const previewPort = 4173
const harnessPort = 4174
const pages = Boolean(process.env.GITHUB_ACTIONS)
const previewUrl = pages ? `http://127.0.0.1:${previewPort}/kdcut/` : `http://127.0.0.1:${previewPort}/`
const goldenUrl = pages ? `http://127.0.0.1:${harnessPort}/kdcut/golden.html` : `http://127.0.0.1:${harnessPort}/golden.html`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 90_000,
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: {
      args: ['--js-flags=--expose-gc'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: `npm run preview -- --host 127.0.0.1 --port ${previewPort} --strictPort`,
      url: previewUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${harnessPort} --strictPort`,
      url: goldenUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
