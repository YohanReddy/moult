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

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["src/**/*.{ts,tsx}"], ignores: ["src/lib/tokens/**"], rules: tokenRules },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "test-results/**", "playwright-report/**"]),
]);

export default eslintConfig;
