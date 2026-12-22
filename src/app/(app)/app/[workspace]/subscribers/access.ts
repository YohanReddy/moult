import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";

/** Subscribers are personal data: owners and admins only. Others get a 404, as with the audit log. */
export async function requireSubscriberAccess(slug: string, path = "") {
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/subscribers${path}`);
  if (!can(access.role, "subscribers.manage", { requireReview: access.requireReview })) notFound();
  return { user, access };
}

const KEYS = ["q", "status", "product", "cursor"] as const;

export function readQuery(raw: Record<string, string | string[] | undefined>) {
  const query: Partial<Record<(typeof KEYS)[number], string>> = {};
  for (const key of KEYS) {
    const value = raw[key];
    if (typeof value === "string" && value) query[key] = value;
  }
  return query;
}
