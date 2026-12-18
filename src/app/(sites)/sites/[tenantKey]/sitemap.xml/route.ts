import { getSiteFeed, getTenant } from "@/server/services/site";
import { tenantBaseUrl } from "@/server/site-url";
import { xmlResponse } from "../feed-xml";

export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/sitemap.xml">) {
  const tenantKey = decodeURIComponent((await params).tenantKey);
  const tenant = await getTenant(tenantKey);
  if (!tenant) return new Response("Not found", { status: 404 });
  const base = tenantBaseUrl(tenantKey);
  const feed = await getSiteFeed(tenant.id);
  const latest = feed[0]?.updatedAt;
  const urls = [
    `  <url><loc>${base}/</loc>${latest ? `<lastmod>${latest.toISOString()}</lastmod>` : ""}</url>`,
    ...feed.map((update) => `  <url><loc>${base}/${update.slug}</loc><lastmod>${update.updatedAt.toISOString()}</lastmod></url>`),
  ];
  return xmlResponse(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    "application/xml",
  );
}
