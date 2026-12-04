import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5178';

export default defineConfig({
  testDir: './tests',
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5178 --strictPort',
    url: baseURL,
    env: { VITE_API_BASE_URL: `${baseURL}/api/v1` },
  },
});
