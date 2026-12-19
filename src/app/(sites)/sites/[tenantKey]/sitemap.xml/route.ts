import { getSitemapEntries, getTenant } from "@/server/services/site";
import { absoluteUrl } from "@/server/site-url";
import { escapeXml, xmlResponse } from "../feed-xml";

export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/sitemap.xml">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  const { updates, collections } = await getSitemapEntries(tenant.id);
  const url = (path: string) => escapeXml(absoluteUrl(tenant.location, path));
  const latest = updates.reduce<Date | null>((max, update) => (!max || update.updatedAt > max ? update.updatedAt : max), null);
  const entries = [
    `  <url><loc>${url("/")}</loc>${latest ? `<lastmod>${latest.toISOString()}</lastmod>` : ""}</url>`,
    ...updates.map((update) => `  <url><loc>${url(`/${update.slug}`)}</loc><lastmod>${update.updatedAt.toISOString()}</lastmod></url>`),
    ...collections.map((collection) => `  <url><loc>${url(`/collections/${collection.slug}`)}</loc><lastmod>${collection.updatedAt.toISOString()}</lastmod></url>`),
  ];
  return xmlResponse(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`,
    "application/xml",
  );
}
