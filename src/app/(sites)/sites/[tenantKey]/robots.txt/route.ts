import { getTenant } from "@/server/services/site";
import { tenantBaseUrl } from "@/server/site-url";

export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/robots.txt">) {
  const tenantKey = decodeURIComponent((await params).tenantKey);
  const tenant = await getTenant(tenantKey);
  if (!tenant) return new Response("Not found", { status: 404 });
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${tenantBaseUrl(tenantKey)}/sitemap.xml\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
