import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    // A stuck click fails here instead of using up the whole test's time.
    actionTimeout: 15_000,
    baseURL: `http://localhost:${port}`,
    ...devices["Desktop Chrome"],
    contextOptions: { reducedMotion: "reduce" },
    // Optional: point at an already installed Chromium instead of the bundled download.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: `pnpm dev --port ${port}`,
    // The app, auth and site hosts all follow the port, so a second checkout can run beside this one.
    env: {
      APP_URL: `http://localhost:${port}`,
      BETTER_AUTH_URL: `http://localhost:${port}`,
      SITES_DOMAIN: `localhost:${port}`,
      // Phase 4 delivers webhooks to a receiver on this machine and signs its own GitHub events.
      WEBHOOKS_ALLOW_PRIVATE: "true",
      GITHUB_APP_SLUG: "moult-e2e",
      GITHUB_APP_CLIENT_ID: "e2e-client",
      GITHUB_APP_CLIENT_SECRET: "e2e-client-secret",
      GITHUB_APP_WEBHOOK_SECRET: "e2e-webhook-secret",
      // Phase 5 signs its own delivery events and turns on the tracking setting.
      RESEND_WEBHOOK_SECRET: "whsec_ZTJlLXJlc2VuZC1zZWNyZXQ=",
      EMAIL_FROM_TRACKED: "Moult <updates@track.moult.test>",
    },
    url: `http://localhost:${port}/dev/design`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
