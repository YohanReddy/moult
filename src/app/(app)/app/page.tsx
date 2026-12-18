import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { listWorkspaces } from "@/server/services/workspaces";

export default async function AppIndex() {
  const user = await requireUser("/app");
  const workspaces = await listWorkspaces(user.id);
  redirect(workspaces.length ? `/app/${workspaces[0].slug}/updates` : "/app/new");
}
