import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Design tokens are law (moult-docs/docs/decisions.md D12): raw hex colors and arbitrary
// Tailwind values are rejected everywhere except src/lib/tokens. Arbitrary *variants*
// such as data-[state=open]: stay allowed because Radix exposes state via data attributes.
const HEX = "#[0-9a-fA-F]{3,8}\\b";
const ARBITRARY_VALUE = "(^|\\s)[a-z0-9:!-]*[a-z0-9]-\\[[^\\]]+\\](\\s|$)";
const tokenRules = {
  "no-restricted-syntax": [
    "error",
    { selector: `Literal[value=/${HEX}/]`, message: "Use a design token instead of a raw hex color." },
    { selector: `TemplateElement[value.raw=/${HEX}/]`, message: "Use a design token instead of a raw hex color." },
    { selector: `Literal[value=/${ARBITRARY_VALUE}/]`, message: "Arbitrary Tailwind values are not allowed. Add a token." },
    { selector: `TemplateElement[value.raw=/${ARBITRARY_VALUE}/]`, message: "Arbitrary Tailwind values are not allowed. Add a token." },
  ],
};

// Tenant isolation (CLAUDE.md): tables and the raw client are reachable only inside src/server/db,
// where every tenant query goes through withWorkspace(). Tests may reach in to probe RLS directly.
const dataAccessRules = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: ["@/server/db/schema", "@/server/db/client", "**/db/schema", "**/db/client"],
          message: "Query tables through src/server/db/queries, never directly.",
        },
      ],
    },
  ],
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Theme tests feed customer-chosen accent colors through the theme code; those are data, not styling.
  { files: ["src/**/*.{ts,tsx}"], ignores: ["src/lib/tokens/**", "src/lib/theme/*.test.ts"], rules: tokenRules },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/db/**", "src/test/**", "src/**/*.test.ts"],
    rules: dataAccessRules,
  },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // Destructuring a field away (`const { secret, ...rest } = row`) is how we drop columns.
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
    },
  },
  // The CLI writes whole HTML documents itself; Next.js never renders them.
  { files: ["packages/cli/**"], rules: { "@next/next/no-head-element": "off", "@next/next/no-css-tags": "off" } },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "test-results/**", "playwright-report/**", "packages/cli/dist/**"]),
]);

export default eslintConfig;
