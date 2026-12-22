/*
 * Lighthouse CI for the public default theme (CLAUDE.md quality gate 5).
 * Run with `pnpm lighthouse`: it builds for production and serves on port 3100, where
 * the seeded "halyard" workspace answers at halyard.localhost:3100. Seed first (`pnpm db:seed`).
 * Lighthouse's default mobile profile with simulated throttling is used, the stricter of its presets.
 */
const port = 3100;
const site = `http://halyard.localhost:${port}`;

module.exports = {
  ci: {
    collect: {
      startServerCommand: `pnpm start --port ${port}`,
      startServerReadyPattern: "Ready in",
      url: [`${site}/`, `${site}/deploy-windows`, `${site}/subscribe`],
      numberOfRuns: 3,
      settings: { chromeFlags: "--headless=new" },
    },
    assert: {
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 0.95 }],
        "categories:seo": ["error", { minScore: 0.95 }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci" },
  },
};
