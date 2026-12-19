import "server-only";
import { and, eq, inArray, lt, or } from "drizzle-orm";
import { db } from "../client";
import { domains, workspaceMembers, users, workspaces } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

/*
 * Custom domains. The table has no RLS (the proxy resolves hostnames before any workspace is
 * known), so every query here filters by workspace explicitly, and writes that also touch tenant
 * tables (audit) run inside withWorkspace.
 */

export type DomainRow = typeof domains.$inferSelect;
export type DomainPatch = Partial<Omit<DomainRow, "id" | "workspaceId" | "hostname" | "createdAt">>;

export async function selectWorkspaceDomains(workspaceId: string) {
  return db.select().from(domains).where(eq(domains.workspaceId, workspaceId)).orderBy(domains.createdAt);
}

export async function selectDomain(workspaceId: string, domainId: string) {
  const [row] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.workspaceId, workspaceId), eq(domains.id, domainId)));
  return row ?? null;
}

/** For jobs, which receive ids only. */
export async function selectDomainById(domainId: string) {
  const [row] = await db.select().from(domains).where(eq(domains.id, domainId));
  return row ?? null;
}

/** Domains the daily sweep looks at: live ones, and setups whose own polling may have stopped. */
export async function selectDomainsToRecheck() {
  return db.select({ id: domains.id }).from(domains).where(inArray(domains.status, ["active", "misconfigured", "pending_ownership", "verifying"]));
}

/**
 * Claims a hostname. A stale claim by anyone (unproven past its expiry, or failed) gives way,
 * so nobody can hold a domain they never proved they own.
 */
export async function insertDomain(input: { workspaceId: string; actorId: string; hostname: string; verificationToken: string; expiresAt: Date }) {
  return withWorkspace({ workspaceId: input.workspaceId }, async (tx) => {
    await tx
      .delete(domains)
      .where(
        and(
          eq(domains.hostname, input.hostname),
          or(eq(domains.status, "failed"), and(eq(domains.status, "pending_ownership"), lt(domains.expiresAt, new Date()))),
        ),
      );
    const [row] = await tx
      .insert(domains)
      .values({ workspaceId: input.workspaceId, hostname: input.hostname, verificationToken: input.verificationToken, expiresAt: input.expiresAt })
      .returning();
    await appendAudit(tx, { workspaceId: input.workspaceId, actorId: input.actorId, action: "domain.added", targetType: "domain", targetId: row.id, metadata: { hostname: row.hostname } });
    return row;
  });
}

/** Writes a check's outcome. `audit` records a status change worth showing in the audit log. */
export async function updateDomainRow(row: DomainRow, patch: DomainPatch, audit?: { action: string; actorId: string | null }) {
  return withWorkspace({ workspaceId: row.workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(domains)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(domains.id, row.id), eq(domains.workspaceId, row.workspaceId)))
      .returning();
    if (audit && updated) {
      await appendAudit(tx, {
        workspaceId: row.workspaceId,
        actorId: audit.actorId,
        action: audit.action,
        targetType: "domain",
        targetId: row.id,
        metadata: { hostname: row.hostname, status: updated.status },
      });
    }
    return updated ?? null;
  });
}

export async function deleteDomainRow(row: DomainRow, actorId: string) {
  await withWorkspace({ workspaceId: row.workspaceId }, async (tx) => {
    await tx.delete(domains).where(and(eq(domains.id, row.id), eq(domains.workspaceId, row.workspaceId)));
    await appendAudit(tx, { workspaceId: row.workspaceId, actorId, action: "domain.removed", targetType: "domain", targetId: row.id, metadata: { hostname: row.hostname } });
  });
}

/** Who hears about a broken domain: owners and admins. */
export async function selectDomainContacts(workspaceId: string) {
  return db
    .select({ email: users.email, name: users.name, workspaceName: workspaces.name, workspaceSlug: workspaces.slug })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), inArray(workspaceMembers.role, ["owner", "admin"])));
}

/* ------------------------------------------------------- Subdirectory hosting */

export async function selectSubdirectory(workspaceId: string) {
  const [row] = await db
    .select({ basePath: workspaces.basePath, canonicalOrigin: workspaces.canonicalOrigin, slug: workspaces.slug })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row ?? null;
}

export async function updateSubdirectory(workspaceId: string, actorId: string, value: { basePath: string; canonicalOrigin: string } | null) {
  await withWorkspace({ workspaceId }, async (tx) => {
    const [before] = await tx.select({ basePath: workspaces.basePath, canonicalOrigin: workspaces.canonicalOrigin }).from(workspaces).where(eq(workspaces.id, workspaceId));
    await tx
      .update(workspaces)
      .set({ basePath: value?.basePath ?? null, canonicalOrigin: value?.canonicalOrigin ?? null, updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId));
    await appendAudit(tx, {
      workspaceId,
      actorId,
      action: "workspace.subdirectory_changed",
      targetType: "workspace",
      targetId: workspaceId,
      metadata: { from: before?.canonicalOrigin ? `${before.canonicalOrigin}${before.basePath}` : null, to: value ? `${value.canonicalOrigin}${value.basePath}` : null },
    });
  });
}
