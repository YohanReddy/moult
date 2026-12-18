import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices["Desktop Chrome"],
    contextOptions: { reducedMotion: "reduce" },
    // Optional: point at an already installed Chromium instead of the bundled download.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "pnpm dev",
    url: `http://localhost:${port}/dev/design`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
