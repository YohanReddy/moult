import "server-only";
import { ImageResponse } from "next/og";
import { accentPalette } from "@/lib/tokens/contrast";
import { OG_COLORS } from "@/lib/tokens/og";
import type { Theme } from "@/lib/theme/schema";
import { readObject } from "@/server/storage";
import type { ThemeImages } from "@/server/services/theme";

export const OG_SIZE = { width: 1200, height: 630 };

/** Satori draws PNG, JPEG and GIF. A WebP logo falls back to the name tile. */
async function logoDataUri(images: ThemeImages, mode: "light" | "dark") {
  const logo = mode === "dark" ? (images.logoDark ?? images.logoLight) : (images.logoLight ?? images.logoDark);
  if (!logo || !["image/png", "image/jpeg", "image/gif"].includes(logo.mimeType)) return null;
  const bytes = await readObject(logo.key);
  if (!bytes) return null;
  return { src: `data:${logo.mimeType};base64,${bytes.toString("base64")}`, width: Math.round((logo.width / logo.height) * 56), height: 56 };
}

/**
 * A social card in the site's theme: logo or name, the title, and a line of meta. Dark sites get a
 * dark card ("match visitor" sites use light, the common case for link previews).
 */
export async function renderOgImage(input: {
  siteName: string;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  theme: Pick<Theme, "accentColor" | "colorMode">;
  images: ThemeImages;
}) {
  const mode = input.theme.colorMode === "dark" ? "dark" : "light";
  const colors = OG_COLORS[mode];
  const accent = input.theme.accentColor ? accentPalette(input.theme.accentColor, mode).accentText : colors.accent;
  const logo = await logoDataUri(input.images, mode);
  const title = input.title.length > 110 ? `${input.title.slice(0, 107)}…` : input.title;
  const subtitle = input.subtitle && input.subtitle.length > 160 ? `${input.subtitle.slice(0, 157)}…` : input.subtitle;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: colors.surface, color: colors.fg, padding: 72, borderLeft: `16px solid ${accent}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo.src} width={logo.width} height={logo.height} alt="" />
          ) : (
            <div style={{ display: "flex", width: 56, height: 56, borderRadius: 12, background: colors.tile, color: colors.tileFg, alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 600 }}>
              {input.siteName.slice(0, 1)}
            </div>
          )}
          <div style={{ display: "flex", fontSize: 30, color: colors.muted }}>
            {logo ? "Changelog" : `${input.siteName} Changelog`}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 24 }}>
          <div style={{ display: "flex", fontSize: title.length > 60 ? 56 : 68, fontWeight: 600, lineHeight: 1.1, letterSpacing: -1.5 }}>{title}</div>
          {subtitle ? <div style={{ display: "flex", fontSize: 30, color: colors.muted, lineHeight: 1.35 }}>{subtitle}</div> : null}
        </div>
        {input.meta ? <div style={{ display: "flex", fontSize: 26, color: colors.subtle }}>{input.meta}</div> : null}
      </div>
    ),
    { ...OG_SIZE, headers: { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" } },
  );
}
