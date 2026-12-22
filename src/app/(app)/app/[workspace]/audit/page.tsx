import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { AUDIT_AREAS, listAudit, type AuditQuery } from "@/server/services/audit";
import { getMembers } from "@/server/services/workspaces";
import { AuditLog } from "./audit-log";

export const metadata: Metadata = { title: "Audit log" };

const KEYS = ["area", "actor", "from", "to", "cursor"] as const;

export default async function AuditPage({ params, searchParams }: PageProps<"/app/[workspace]/audit">) {
  const { workspace: slug } = await params;
  const raw = await searchParams;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/audit`);
  if (!can(access.role, "audit.read", { requireReview: access.requireReview })) notFound();

  const query: AuditQuery = {};
  for (const key of KEYS) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query[key] = first;
  }
  const [page, { members }] = await Promise.all([listAudit(user.id, access.id, query), getMembers(user.id, access.id)]);

  return (
    <AuditLog
      workspaceSlug={access.slug}
      timezone={access.timezone}
      query={query}
      areas={[...AUDIT_AREAS]}
      actors={members.map(({ userId, name }) => ({ id: userId, name }))}
      nextCursor={page.nextCursor}
      entries={page.items.map((entry) => ({
        id: entry.id,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: (entry.metadata ?? {}) as Record<string, unknown>,
        createdAt: entry.createdAt.toISOString(),
        actorName: entry.actorName ?? (entry.apiKeyName ? `API key “${entry.apiKeyName}”` : null),
      }))}
    />
  );
}
