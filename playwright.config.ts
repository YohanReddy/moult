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
    command: `pnpm dev --port ${port}`,
    // The app, auth and site hosts all follow the port, so a second checkout can run beside this one.
    env: { APP_URL: `http://localhost:${port}`, BETTER_AUTH_URL: `http://localhost:${port}`, SITES_DOMAIN: `localhost:${port}` },
    url: `http://localhost:${port}/dev/design`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
