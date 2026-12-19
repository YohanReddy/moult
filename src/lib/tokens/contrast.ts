/*
 * Accent color math for public themes. A customer picks any accent; from it we derive:
 * - the foreground for text on accent fills (white or near-black, whichever reads better),
 * - an accent for text and links that meets WCAG AA (4.5:1) on the page surface, nudged darker
 *   on light surfaces and lighter on dark ones until it does,
 * and a warning when the accent itself is too faint to stand out as a fill or border (below 3:1).
 * The surfaces match tokens.css.
 */

export const THEME_SURFACES = { light: "#ffffff", dark: "#1a1918" } as const;
const INK = { light: "#ffffff", dark: "#1c1a18" } as const;

export const TEXT_CONTRAST = 4.5;
export const UI_CONTRAST = 3;

type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0")).join("")}`;
}

function channel(value: number) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) throw new Error(`Not a hex color: ${hex}`);
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** WCAG contrast ratio between two colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text color to put on an accent fill: white or near-black, whichever has more contrast. */
export function foregroundOn(fill: string): string {
  return contrastRatio(fill, INK.light) >= contrastRatio(fill, INK.dark) ? INK.light : INK.dark;
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * amount) as Rgb;
}

/**
 * The accent adjusted, as little as needed, to reach `target` contrast on `surface`: mixed toward
 * black on light surfaces and toward white on dark ones.
 */
export function adjustForContrast(accent: string, surface: string, target = TEXT_CONTRAST): string {
  if (contrastRatio(accent, surface) >= target) return accent.toLowerCase();
  const rgb = parseHex(accent);
  if (!rgb) throw new Error(`Not a hex color: ${accent}`);
  const toward: Rgb = luminance(surface) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  // Binary search for the smallest mix that meets the target.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step += 1) {
    const middle = (low + high) / 2;
    if (contrastRatio(toHex(mix(rgb, toward, middle)), surface) >= target) high = middle;
    else low = middle;
  }
  return toHex(mix(rgb, toward, high));
}

export type AccentPalette = {
  accent: string;
  accentFg: string;
  accentText: string;
  /** True when the accent as a fill or border is below 3:1 against the surface. */
  lowContrast: boolean;
};

/** Everything the public theme needs from one accent, for one surface. */
export function accentPalette(accent: string, mode: keyof typeof THEME_SURFACES): AccentPalette {
  const surface = THEME_SURFACES[mode];
  const value = accent.toLowerCase();
  return {
    accent: value,
    accentFg: foregroundOn(value),
    accentText: adjustForContrast(value, surface),
    lowContrast: contrastRatio(value, surface) < UI_CONTRAST,
  };
}

/** Mixes two hex colors; `amount` 0 gives `a`, 1 gives `b`. */
export function mixHex(a: string, b: string, amount: number): string {
  const from = parseHex(a);
  const to = parseHex(b);
  if (!from || !to) throw new Error(`Not a hex color: ${a} or ${b}`);
  return toHex(mix(from, to, amount));
}

/** The accent's hover shade: a little darker on light surfaces, a little lighter on dark ones. */
export function hoverShade(accent: string, mode: keyof typeof THEME_SURFACES): string {
  return mixHex(accent, mode === "light" ? "#000000" : "#ffffff", 0.12);
}

/** The Moult default accent (tokens.css --accent), the color picker's starting value. */
export const DEFAULT_ACCENT = "#3a4fc4";
