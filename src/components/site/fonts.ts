import { Inter, Newsreader } from "next/font/google";

/** Default public theme typography. Phase 3 turns this into the curated theme font list. */
const display = Newsreader({ variable: "--font-newsreader", subsets: ["latin"] });
const body = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const siteFontVariables = `${display.variable} ${body.variable}`;
