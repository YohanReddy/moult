import { accentPalette, hoverShade } from "./contrast";

/** Colors for the in-app widget, which runs on other people's pages. Values match tokens.css. */
const BASE = {
  light: { surface: "#ffffff", hover: "#f4f3f0", fg: "#1c1a18", muted: "#57524c", border: "#ebe9e5", control: "#8a837c", error: "#b8322a", accent: "#3a4fc4" },
  dark: { surface: "#1a1918", hover: "#222120", fg: "#f4f2ef", muted: "#bab4ad", border: "#2c2a28", control: "#968f88", error: "#f08a80", accent: "#4c5ed0" },
} as const;

export function widgetColors(accent: string | null, mode: "light" | "dark") {
  const { accent: fallback, ...base } = BASE[mode];
  const palette = accentPalette(accent ?? fallback, mode);
  return { ...base, accent: palette.accent, accentHover: hoverShade(palette.accent, mode), accentFg: palette.accentFg, accentText: palette.accentText };
}
