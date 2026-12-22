import { getTenant, getWidgetData } from "@/server/services/site";

/** The latest published updates, for the in-app widget and anyone else. Public data, readable from any origin. */
export async function GET(request: Request, { params }: RouteContext<"/sites/[tenantKey]/widget.json">) {
  const cors = { "Access-Control-Allow-Origin": "*" };
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return Response.json({ error: "Not found" }, { status: 404, headers: cors });
  const product = new URL(request.url).searchParams.get("product")?.slice(0, 100);
  return Response.json(await getWidgetData(tenant, product || undefined), {
    headers: { ...cors, "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "X-Robots-Tag": "noindex" },
  });
}
