import { ImageResponse } from "next/og";
import { accentPalette } from "@/lib/tokens/contrast";
import { OG_COLORS } from "@/lib/tokens/og";
import { getSiteTheme, getTenant } from "@/server/services/site";
import { readObject } from "@/server/storage";

const headers = { "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" };

/** The site's favicon: the uploaded one when set, else the site's initial on its accent. */
export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/site-icon.png">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  const { theme, images } = await getSiteTheme(tenant.id);
  if (images.favicon) {
    const bytes = await readObject(images.favicon.key);
    if (bytes) return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": images.favicon.mimeType } });
  }
  const fill = theme.accentColor ? accentPalette(theme.accentColor, "light") : { accent: OG_COLORS.light.tile, accentFg: OG_COLORS.light.tileFg };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 14, background: fill.accent, color: fill.accentFg, fontSize: 40, fontWeight: 600 }}>
        {tenant.name.slice(0, 1).toUpperCase()}
      </div>
    ),
    { width: 64, height: 64, headers },
  );
}
