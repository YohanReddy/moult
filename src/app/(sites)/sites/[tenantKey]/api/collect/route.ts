import { handleCollect } from "@/server/collect";

/** Reachable at /api/collect on every address a site has. */
export async function POST(request: Request, { params }: RouteContext<"/sites/[tenantKey]/api/collect">) {
  return handleCollect(request, decodeURIComponent((await params).tenantKey));
}
