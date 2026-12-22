import { env } from "@/lib/env";
import { actionContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { similarUpdates } from "@/server/services/ai";

/** Not a Server Action: those run one at a time, and this must never hold up autosave. */
export async function POST(request: Request, { params }: RouteContext<"/api/ai/[workspace]/similar/[id]">) {
  const headers = { "cache-control": "no-store" };
  // Signed in by cookie, so only our own pages may call it.
  if (request.headers.get("origin") !== new URL(env.APP_URL).origin) return Response.json({ similar: [] }, { status: 403, headers });
  try {
    const { workspace, id } = await params;
    const { user, access } = await actionContext(workspace);
    return Response.json({ similar: await similarUpdates(user.id, access.id, id) }, { headers });
  } catch (error) {
    if (error instanceof AppError) return Response.json({ similar: [] }, { status: 403, headers });
    throw error;
  }
}
