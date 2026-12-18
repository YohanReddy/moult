/**
 * Typed catalog of design tokens. Values live in tokens.css; this file only names them
 * so tooling and the /dev/design reference can enumerate them without duplicating values.
 */

export const colorTokens = {
  Surfaces: ["canvas", "surface", "subtle", "muted"],
  Text: ["fg", "fg-muted", "fg-subtle", "fg-faint"],
  Borders: ["border", "border-strong"],
  Accent: ["accent", "accent-hover", "accent-text", "accent-subtle", "accent-subtle-fg"],
  Success: ["success", "success-subtle", "success-subtle-fg"],
  Warning: ["warning", "warning-subtle", "warning-subtle-fg"],
  Danger: ["danger", "danger-hover", "danger-text", "danger-subtle", "danger-subtle-fg"],
} as const satisfies Record<string, readonly string[]>;

export const typeScale = [
  { token: "text-3xl", size: "36 / 44", use: "Public update title" },
  { token: "text-2xl", size: "28 / 36", use: "Public feed titles" },
  { token: "text-xl", size: "22 / 30", use: "Public h2" },
  { token: "text-lg", size: "18 / 28", use: "Dashboard page title" },
  { token: "text-md", size: "16 / 26", use: "Public body" },
  { token: "text-base", size: "14 / 22", use: "Dialog body" },
  { token: "text-sm", size: "13 / 20", use: "Dashboard body, controls" },
  { token: "text-xs", size: "12 / 16", use: "Badges, meta" },
] as const;

export const radiusScale = [
  { token: "rounded-xs", value: "3px" },
  { token: "rounded-sm", value: "4px" },
  { token: "rounded-md", value: "6px" },
  { token: "rounded-lg", value: "10px" },
  { token: "rounded-full", value: "pill" },
] as const;

export const spacingScale = [1, 2, 3, 4, 6, 8, 12] as const;
