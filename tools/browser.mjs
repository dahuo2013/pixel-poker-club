import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

// Prefer an installed Windows browser, otherwise use Playwright's managed Chromium.
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(existsSync);

export const launchOptions = executablePath ? { executablePath } : {};
export const launchBrowser = () => chromium.launch(launchOptions);
