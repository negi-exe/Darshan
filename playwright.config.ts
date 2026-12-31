import { defineConfig, devices } from "@playwright/test";
import { PORT } from "./e2e/settings.mjs";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Set CHROMIUM_PATH to use a browser you already have instead of `npx playwright install chromium`.
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 740 }, hasTouch: true } },
  ],
  // Run `npm run build` first. These tests exercise dist/, not the source.
  webServer: { command: "node e2e/server.mjs", port: PORT, reuseExistingServer: false },
});
