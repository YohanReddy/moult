import { getSiteTheme, getTenant } from "@/server/services/site";
import { renderOgImage } from "@/server/og";
import { readObject } from "@/server/storage";

/** The site's social image: the uploaded one when set, else a card generated from the theme. */
export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/og.png">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  const { theme, images } = await getSiteTheme(tenant.id);
  if (images.ogImage) {
    const bytes = await readObject(images.ogImage.key);
    if (bytes) {
      return new Response(new Uint8Array(bytes), {
        headers: { "Content-Type": images.ogImage.mimeType, "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" },
      });
    }
  }
  return renderOgImage({
    siteName: tenant.name,
    title: theme.headline ?? `What’s new in ${tenant.name}`,
    subtitle: theme.tagline ?? "New features, improvements and fixes, as they ship.",
    theme,
    images,
  });
}
