/**
 * Typography pairings a public theme can pick. Each names the CSS variables that
 * src/components/site/fonts.ts defines with next/font, so fonts are self-hosted (no request to
 * Google from a visitor's browser) and only the pairing in use is downloaded.
 */
export const THEME_FONTS = {
  editorial: { label: "Editorial", description: "Newsreader headings, Inter text", display: "--font-newsreader", body: "--font-inter", displaySerif: true },
  modern: { label: "Modern", description: "Inter throughout", display: "--font-inter", body: "--font-inter", displaySerif: false },
  geist: { label: "Geist", description: "Geist throughout", display: "--font-geist-site", body: "--font-geist-site", displaySerif: false },
  plex: { label: "Plex", description: "IBM Plex Sans throughout", display: "--font-plex", body: "--font-plex", displaySerif: false },
  classic: { label: "Classic", description: "Source Serif headings, Source Sans text", display: "--font-source-serif", body: "--font-source-sans", displaySerif: true },
  expressive: { label: "Expressive", description: "Fraunces headings, Instrument Sans text", display: "--font-fraunces", body: "--font-instrument", displaySerif: true },
  technical: { label: "Technical", description: "Space Grotesk headings, Inter text", display: "--font-space-grotesk", body: "--font-inter", displaySerif: false },
  friendly: { label: "Friendly", description: "DM Sans throughout", display: "--font-dm-sans", body: "--font-dm-sans", displaySerif: false },
  system: { label: "System", description: "The reader's system font, nothing to download", display: null, body: null, displaySerif: false },
} as const;

export type ThemeFont = keyof typeof THEME_FONTS;
export const THEME_FONT_IDS = Object.keys(THEME_FONTS) as [ThemeFont, ...ThemeFont[]];

const SANS_FALLBACK = "ui-sans-serif, system-ui, sans-serif";
const SERIF_FALLBACK = "ui-serif, Georgia, serif";

/** font-family values for the theme's display and body text. */
export function fontStacks(font: ThemeFont) {
  const entry = THEME_FONTS[font];
  return {
    display: entry.display ? `var(${entry.display}), ${entry.displaySerif ? SERIF_FALLBACK : SANS_FALLBACK}` : SANS_FALLBACK,
    body: entry.body ? `var(${entry.body}), ${SANS_FALLBACK}` : SANS_FALLBACK,
  };
}
