import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { requireUser } from "@/server/auth/session";
import { readConnectState, startSignIn } from "@/server/services/github";

/** The GitHub App's setup URL: people land here after installing it. Continues to sign-in to confirm access. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const user = await requireUser(`/api/github/setup?${params}`);
  const state = readConnectState(params.get("state"), user.id);
  // Without our state (say, after changing repositories on GitHub) there is no telling which workspace is meant.
  if (!state) redirect("/app");
  const back = `/app/${state.workspaceSlug}/developers/github`;
  // In some organizations an owner has to approve the installation first.
  if (params.get("setup_action") === "request") redirect(`${back}?notice=requested`);
  const installationId = Number(params.get("installation_id"));
  if (!Number.isSafeInteger(installationId) || installationId <= 0) redirect(`${back}?notice=failed`);
  redirect(await startSignIn(user.id, { id: state.workspaceId, slug: state.workspaceSlug }, installationId));
}
