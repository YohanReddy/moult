import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";

/** The developer pages are for owners and admins. Others get a 404, as with the audit log. */
export async function requireDeveloper(slug: string, path: string) {
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/developers${path}`);
  if (!can(access.role, "api_keys.manage", { requireReview: access.requireReview })) notFound();
  return { user, access };
}
