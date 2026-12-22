import type { NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { exportContent } from "@/server/services/transfer";
import { requireDeveloper } from "../access";

/** Downloads the workspace's content, or one product's (?product=slug), as a zip. */
export async function GET(request: NextRequest, { params }: RouteContext<"/app/[workspace]/developers/export">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/transfer");
  try {
    const { stream, filename } = await exportContent(user.id, access.id, request.nextUrl.searchParams.get("product") ?? undefined);
    return new Response(stream, {
      headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${filename}"`, "cache-control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof AppError) return new Response(error.message, { status: error.code === "not_found" ? 404 : 403 });
    throw error;
  }
}
