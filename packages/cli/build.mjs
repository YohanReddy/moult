/*
 * Bundles the CLI into one file. The preview uses the public site's own components and design
 * tokens, compiled in here, so it renders what the default theme renders.
 */
import { execFileSync } from "node:child_process";
import { chmod, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { version } = JSON.parse(await readFile(here("package.json"), "utf8"));

execFileSync(here("node_modules/.bin/tailwindcss"), ["-i", here("src/preview.css"), "-o", here("dist/preview.css"), "--minify"], { cwd: here("."), stdio: ["ignore", "ignore", "pipe"] });
const css = await readFile(here("dist/preview.css"), "utf8");

await build({
  entryPoints: [here("src/main.ts")],
  outfile: here("dist/moult.mjs"),
  bundle: true,
  minify: true,
  platform: "node",
  target: "node22",
  format: "esm",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', __VERSION__: JSON.stringify(version), __PREVIEW_CSS__: JSON.stringify(css) },
  // React's server build is CommonJS and requires node: modules.
  banner: { js: '#!/usr/bin/env node\nimport { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  plugins: [
    {
      // The site components expect Next.js. Outside it, links are plain links and the web fonts
      // (which next/font downloads at build time) give way to the theme's system fallbacks.
      name: "without-next",
      setup({ onResolve }) {
        onResolve({ filter: /^next\/link$/ }, () => ({ path: here("src/shims/link.tsx") }));
        onResolve({ filter: /^\.\/fonts$/ }, ({ importer }) => (importer.includes("components/site") ? { path: here("src/shims/fonts.ts") } : undefined));
      },
    },
  ],
  logLevel: "warning",
});
await chmod(here("dist/moult.mjs"), 0o755);
