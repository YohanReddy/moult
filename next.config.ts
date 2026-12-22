import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@moult/mdx"],
  // Subdirectory hosting (D35): a customer serving a changelog at example.com/changelog may run
  // their own Next.js app, which owns /_next. Our static files live under /_moult/_next instead,
  // so the customer's proxy forwards /changelog/* and /_moult/* and nothing collides.
  assetPrefix: "/_moult",
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
