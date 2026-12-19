import { THEME_SURFACES, accentPalette, adjustForContrast, hoverShade, mixHex } from "@/lib/tokens/contrast";
import { THEME_ROOT, sanitizeCustomCss } from "./css";
import { fontStacks } from "./fonts";
import type { Theme } from "./schema";

/*
 * The stylesheet a public site renders inside its theme root: the accent tokens derived from the
 * customer's color, the font pairing, then the customer's own CSS. Every value written here is
 * either computed by us or validated by the theme schema, so nothing in it comes from free text
 * except the custom CSS, which is sanitized and scoped again at render (fail closed: dropped).
 */

function accentVars(accent: string, mode: "light" | "dark") {
  const palette = accentPalette(accent, mode);
  const surface = THEME_SURFACES[mode];
  const subtle = mixHex(palette.accent, surface, mode === "light" ? 0.9 : 0.82);
  return [
    `--accent: ${palette.accent}`,
    `--accent-hover: ${hoverShade(palette.accent, mode)}`,
    `--accent-fg: ${palette.accentFg}`,
    `--accent-subtle: ${subtle}`,
    `--accent-subtle-fg: ${adjustForContrast(palette.accentText, subtle)}`,
    `--accent-text: ${palette.accentText}`,
  ];
}

const block = (selector: string, declarations: string[]) => (declarations.length ? `${selector} { ${declarations.join("; ")}; }` : "");

export function themeStylesheet(theme: Pick<Theme, "accentColor" | "font" | "colorMode" | "customCss">) {
  const fonts = fontStacks(theme.font);
  const base = [`--site-display: ${fonts.display}`, `--site-body: ${fonts.body}`];
  const parts: string[] = [];
  if (theme.accentColor) {
    // Light and dark come from the scheme class on the site wrapper (see the site layout).
    parts.push(block(THEME_ROOT, [...base, ...accentVars(theme.accentColor, "light")]));
    parts.push(block(`.dark ${THEME_ROOT}`, accentVars(theme.accentColor, "dark")));
    parts.push(`@media (prefers-color-scheme: dark) { ${block(`.scheme-system ${THEME_ROOT}`, accentVars(theme.accentColor, "dark"))} }`);
  } else {
    parts.push(block(THEME_ROOT, base));
  }
  const custom = sanitizeCustomCss(theme.customCss);
  if (custom.ok && custom.css) parts.push(custom.css);
  return parts.filter(Boolean).join("\n");
}

/** Contrast warnings for the appearance form. */
export function accentWarnings(accent: string | null, colorMode: Theme["colorMode"]) {
  if (!accent) return [];
  const modes = colorMode === "system" ? (["light", "dark"] as const) : [colorMode];
  return modes
    .filter((mode) => accentPalette(accent, mode).lowContrast)
    .map((mode) => `This color is hard to see on the ${mode} background. Buttons and borders may not stand out; links and text use an adjusted shade.`);
}
