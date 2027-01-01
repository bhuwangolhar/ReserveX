import { defineConfig, devices } from '@playwright/test';

// Own ports, so a running dev server is not tested by mistake.
const API_URL = 'http://127.0.0.1:3100';
const WEB_URL = 'http://localhost:4173';

export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'report' }]]
    : 'list',
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  // A phone: that is who buys tickets.
  use: { ...devices['Pixel 7'], baseURL: WEB_URL, trace: 'retain-on-failure' },
  webServer: [
    {
      command:
        'node e2e/check-local-db.mjs && npm run db:migrate && npm run db:seed && npm run start -w @reservex/api',
      cwd: '..',
      url: `${API_URL}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      // These win over .env: the test never reaches Razorpay or sends mail.
      env: {
        PORT: '3100',
        LOG_LEVEL: 'warn',
        CORS_ORIGINS: WEB_URL,
        WEB_URL,
        TRUST_PROXY: '0',
        PAYMENT_PROVIDER: 'fake',
        EMAIL_PROVIDER: 'fake',
        RUN_WORKER_IN_API: 'true',
        AUTH_RATE_LIMIT_MAX: '100',
      },
    },
    {
      command: 'npm run preview -w @reservex/web -- --port 4173 --strictPort',
      cwd: '..',
      url: WEB_URL,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: API_URL },
    },
  ],
});
