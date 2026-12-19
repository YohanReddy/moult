import { getTenant } from "@/server/services/site";
import { absoluteUrl } from "@/server/site-url";

export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/robots.txt">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  return new Response(`User-agent: *\nAllow: /\nDisallow: /search.json\n\nSitemap: ${absoluteUrl(tenant.location, "/sitemap.xml")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
