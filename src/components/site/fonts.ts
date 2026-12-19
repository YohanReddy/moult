import { DM_Sans, Fraunces, Geist, IBM_Plex_Sans, Inter, Instrument_Sans, Newsreader, Source_Sans_3, Source_Serif_4, Space_Grotesk } from "next/font/google";

/*
 * Every font a public theme can pick (src/lib/theme/fonts.ts). next/font self-hosts the files.
 * Only the default pairing is preloaded; the others are declared, and a browser downloads a font
 * file only when text on the page uses it, so a site pays only for its own pairing.
 */
const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], display: "swap" });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const geist = Geist({ variable: "--font-geist-site", subsets: ["latin"], display: "swap", preload: false });
const plex = IBM_Plex_Sans({ variable: "--font-plex", subsets: ["latin"], display: "swap", preload: false });
const sourceSerif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], display: "swap", preload: false });
const sourceSans = Source_Sans_3({ variable: "--font-source-sans", subsets: ["latin"], display: "swap", preload: false });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], display: "swap", preload: false });
const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"], display: "swap", preload: false });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], display: "swap", preload: false });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], display: "swap", preload: false });

export const siteFontVariables = [newsreader, inter, geist, plex, sourceSerif, sourceSans, fraunces, instrument, spaceGrotesk, dmSans]
  .map((font) => font.variable)
  .join(" ");
