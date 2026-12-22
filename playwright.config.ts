import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT ?? 3000);
/** Stands in for Dodo Payments (e2e/dodo-stand-in.mjs). */
const dodoPort = port + 100;
/** Stands in for the Vercel AI Gateway (e2e/ai-stand-in.mjs). */
const aiPort = port + 200;
const dodoSecret = "whsec_ZTJlLWRvZG8tc2VjcmV0";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Pages compile on first use, and several workers wait for the same server.
  expect: { timeout: 10_000 },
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
  webServer: [{
    command: "node e2e/dodo-stand-in.mjs",
    env: { DODO_STAND_IN_PORT: String(dodoPort), DODO_PAYMENTS_WEBHOOK_KEY: dodoSecret, APP_URL: `http://localhost:${port}` },
    url: `http://localhost:${dodoPort}/health`,
    // Never left over from an earlier run with another configuration.
    reuseExistingServer: false,
  }, {
    command: "node e2e/ai-stand-in.mjs",
    env: { AI_STAND_IN_PORT: String(aiPort) },
    url: `http://localhost:${aiPort}/health`,
    reuseExistingServer: false,
  }, {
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
      // Phase 6 buys Pro from the stand-in above, which signs its webhooks with this key.
      DODO_PAYMENTS_API_KEY: "dodo_test_e2e",
      DODO_PAYMENTS_WEBHOOK_KEY: dodoSecret,
      DODO_PAYMENTS_PRODUCT_PRO: "pdt_e2e_pro",
      DODO_API_STAND_IN: `http://localhost:${dodoPort}`,
      // AI answers come from the other stand-in, so they are the same on every run.
      AI_MODEL: "test/writer",
      AI_EMBEDDING_MODEL: "test/embedder",
      AI_GATEWAY_API_KEY: "e2e-gateway-key",
      AI_GATEWAY_STAND_IN: `http://localhost:${aiPort}`,
    },
    url: `http://localhost:${port}/dev/design`,
    reuseExistingServer: true,
    timeout: 120_000,
  }],
});
