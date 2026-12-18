/**
 * Categorical palette for categories and product accents. Values live in tokens.css
 * (`--palette-<name>`); the database stores only these names. Class strings are spelled out in
 * full so Tailwind can see them.
 */
export const PALETTE = ["gray", "blue", "green", "amber", "red", "violet", "teal", "pink"] as const;
export type PaletteColor = (typeof PALETTE)[number];

export const paletteLabels: Record<PaletteColor, string> = {
  gray: "Gray",
  blue: "Blue",
  green: "Green",
  amber: "Amber",
  red: "Red",
  violet: "Violet",
  teal: "Teal",
  pink: "Pink",
};

/** Small solid dot, for pickers and list rows. */
export const paletteDot: Record<PaletteColor, string> = {
  gray: "bg-palette-gray",
  blue: "bg-palette-blue",
  green: "bg-palette-green",
  amber: "bg-palette-amber",
  red: "bg-palette-red",
  violet: "bg-palette-violet",
  teal: "bg-palette-teal",
  pink: "bg-palette-pink",
};

/** Tinted badge: subtle background with readable text. */
export const paletteBadge: Record<PaletteColor, string> = {
  gray: "bg-palette-gray-subtle text-palette-gray-subtle-fg",
  blue: "bg-palette-blue-subtle text-palette-blue-subtle-fg",
  green: "bg-palette-green-subtle text-palette-green-subtle-fg",
  amber: "bg-palette-amber-subtle text-palette-amber-subtle-fg",
  red: "bg-palette-red-subtle text-palette-red-subtle-fg",
  violet: "bg-palette-violet-subtle text-palette-violet-subtle-fg",
  teal: "bg-palette-teal-subtle text-palette-teal-subtle-fg",
  pink: "bg-palette-pink-subtle text-palette-pink-subtle-fg",
};

export function asPaletteColor(value: string | null | undefined): PaletteColor {
  return PALETTE.includes(value as PaletteColor) ? (value as PaletteColor) : "gray";
}

/** The five categories every workspace starts with. Renamable and recolorable, never deletable. */
export const DEFAULT_CATEGORIES = [
  { defaultKey: "features", name: "Features", slug: "features", color: "blue" },
  { defaultKey: "improvements", name: "Improvements", slug: "improvements", color: "green" },
  { defaultKey: "fixes", name: "Fixes", slug: "fixes", color: "amber" },
  { defaultKey: "security", name: "Security", slug: "security", color: "violet" },
  { defaultKey: "breaking", name: "Breaking changes", slug: "breaking-changes", color: "red" },
] as const satisfies readonly { defaultKey: string; name: string; slug: string; color: PaletteColor }[];
