import { formatDate } from "@/lib/format";
import { getSiteTheme, getSiteUpdate, getTenant } from "@/server/services/site";
import { renderOgImage } from "@/server/og";

/** The social card for one published update. Hidden updates have no card (404). */
export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/[slug]/og.png">) {
  const { tenantKey, slug } = await params;
  const tenant = await getTenant(decodeURIComponent(tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  const update = await getSiteUpdate(tenant.id, decodeURIComponent(slug));
  if (!update) return new Response("Not found", { status: 404 });
  const { theme, images } = await getSiteTheme(tenant.id);
  const meta = [update.productName, update.version, formatDate(update.publishedAt, "long")].filter(Boolean).join("  ·  ");
  return renderOgImage({ siteName: tenant.name, title: update.title, subtitle: update.summary || null, meta, theme, images });
}
