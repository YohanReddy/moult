import { SEARCH_MAX_LENGTH } from "@/lib/site-search";
import { getTenant, searchSite } from "@/server/services/site";

/** As-you-type search over published updates. Public data only, so it may be cached briefly. */
export async function GET(request: Request, { params }: RouteContext<"/sites/[tenantKey]/search.json">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return Response.json({ error: "Not found" }, { status: 404 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, SEARCH_MAX_LENGTH);
  const { results } = await searchSite(tenant.id, query);
  return Response.json(
    { results },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300", "X-Robots-Tag": "noindex" } },
  );
}
