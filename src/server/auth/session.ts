import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppError } from "@/server/errors";
import { getWorkspaceAccess } from "@/server/services/workspaces";
import { auth } from "./auth";

export type SessionUser = { id: string; name: string; email: string; emailVerified: boolean };

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email, emailVerified } = session.user;
  return { id, name, email, emailVerified };
}

/** For pages: sends signed-out visitors to sign in, then back to `next`. */
export async function requireUser(next = "/app"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return user;
}

/** For workspace pages: the signed-in member's access, or a 404 that does not reveal whether the workspace exists. */
export async function requireWorkspace(slug: string, next: string) {
  const user = await requireUser(next);
  const access = await getWorkspaceAccess(user.id, slug);
  if (!access) notFound();
  return { user, access };
}

/** For Server Actions: never redirect mid-action, report an error the form can show instead. */
export async function actionContext(slug: string) {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated", "Your session ended. Sign in again.");
  const access = await getWorkspaceAccess(user.id, slug);
  if (!access) throw new AppError("not_found", "Workspace not found.");
  return { user, access };
}
