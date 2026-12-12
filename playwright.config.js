import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
    headless: true,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {},
  },
  webServer: [
    { command: "node scripts/dev.mjs", url: "http://127.0.0.1:4173", reuseExistingServer: false },
    { command: "node scripts/test-api-server.mjs", url: "http://127.0.0.1:8787/leaderboard", reuseExistingServer: false, timeout: 60000 },
  ],
});
