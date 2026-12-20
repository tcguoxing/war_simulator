import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

/**
 * E2E suite for WAR SIMULATOR. Runs against the Vite dev server and reuses one
 * if it is already running on port 5173.
 *
 * Browser selection:
 *   - Uses a locally installed Chrome/Chromium when found (or the path given in
 *     PLAYWRIGHT_CHROME_PATH), so no browser download is needed on a typical dev
 *     machine.
 *   - Otherwise falls back to Playwright's bundled Chromium. Run
 *     `pnpm exec playwright install chromium` once to install it.
 */
const CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROME_PATH,
  process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined,
  process.platform === 'win32' ? 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe' : undefined,
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : undefined,
  process.platform === 'linux' ? '/usr/bin/google-chrome' : undefined,
  process.platform === 'linux' ? '/usr/bin/chromium' : undefined,
  process.platform === 'linux' ? '/usr/bin/chromium-browser' : undefined,
].filter((candidate): candidate is string => Boolean(candidate));
const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
const isWindows = process.platform === 'win32';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    launchOptions: {
      ...(chromePath ? { executablePath: chromePath } : {}),
      args: isWindows ? ['--disable-features=CalculateNativeWinOcclusion'] : [],
    },
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'off',
  },
  webServer: {
    command: isWindows ? 'pnpm.cmd dev' : 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
