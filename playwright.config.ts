import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = process.env.NIGHTTABLE_E2E_DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'night-table-e2e-'));

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 45_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:3301', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build && npm start',
    url: 'http://127.0.0.1:3301/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
    env: { NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '3301', DATA_DIR: dataDir, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'e2e-admin-password', SESSION_SECRET: 'e2e-secret-value', TURN_HOST: '', TURN_SECRET: '' },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 813, height: 912 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'] } },
    { name: 'mobile-landscape', use: { ...devices['iPhone 13'], viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 } } },
  ],
});
