import {defineConfig} from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const externalBase = process.env.E2E_BASE_URL;

/**
 * Browser regression for the assistant. The AI/BFF wire protocol is stubbed per test
 * (e2e/support/ai-mock.ts) with turns captured from real runs, so no backend is needed.
 * Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to reuse an installed Chromium; otherwise run
 * `yarn playwright install chromium` once.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  workers: 2,
  reporter: [["list"]],
  use: {
    baseURL: externalBase ?? `http://localhost:${port}`,
    locale: "vi-VN",
    launchOptions: {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined},
  },
  projects: [
    {name: "desktop-1440", use: {viewport: {width: 1440, height: 900}}},
    {name: "mobile-390", use: {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}},
  ],
  webServer: externalBase
    ? undefined
    : {command: `yarn dev -p ${port}`, url: `http://localhost:${port}/vi/assistant`, reuseExistingServer: true, timeout: 180_000},
});
