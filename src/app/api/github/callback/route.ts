import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { requireUser } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { finishSignIn, readConnectState } from "@/server/services/github";

/** The GitHub App's callback URL: people land here after signing in on GitHub. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const user = await requireUser("/app");
  const state = readConnectState(params.get("state"), user.id);
  if (!state) redirect("/app");
  const back = `/app/${state.workspaceSlug}/developers/github`;
  const code = params.get("code");
  // They pressed Cancel on GitHub.
  if (!code) redirect(back);
  const outcome = await finishSignIn(state, code).catch((error: unknown) => {
    if (error instanceof AppError) return "failed";
    throw error;
  });
  // Messages are looked up by name on the page, so this address cannot be used to show other text.
  redirect(`${back}?notice=${outcome}`);
}
