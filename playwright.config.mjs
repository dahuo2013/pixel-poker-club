import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const executablePath = existsSync(edge) ? edge : existsSync(chrome) ? chrome : undefined;
const venv = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4319',
    viewport: { width: 1440, height: 1000 },
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `${existsSync(venv) ? venv : 'python'} -m backend`,
    url: 'http://127.0.0.1:4319/health',
    reuseExistingServer: false,
    timeout: 15_000,
    env: { PORT: '4319', HOST: '127.0.0.1', BOT_DELAY_MS: '180', AUTO_NEXT_MS: '30000' },
  },
});
