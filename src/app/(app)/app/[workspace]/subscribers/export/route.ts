import type { NextRequest } from "next/server";
import { exportSubscribers } from "@/server/services/subscribers";
import { readQuery, requireSubscriberAccess } from "../access";

/** Downloads the subscribers matching the list's filters as CSV. */
export async function GET(request: NextRequest, { params }: RouteContext<"/app/[workspace]/subscribers/export">) {
  const { user, access } = await requireSubscriberAccess((await params).workspace);
  const csv = await exportSubscribers(user.id, access.id, readQuery(Object.fromEntries(request.nextUrl.searchParams)));
  const filename = `${access.slug}-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}"`, "cache-control": "private, no-store" } });
}
