import "server-only";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { plans } from "@/server/billing/plans";
import { actorUserId, type Actor } from "@/server/actor";
import type { Role } from "@/lib/roles";
import { db, type Transaction } from "../client";
import { DEFAULT_CATEGORIES } from "@/lib/palette";
import { auditLogs, categories, invitations, products, themes, users, workspaceMembers, workspaces } from "../schema";
import { withWorkspace } from "../tenant";
import { onPro } from "./plan";

/**
 * How many members come before this one: the owner first, then whoever joined earlier. Members past
 * the plan's limit keep their role on record but act as viewers.
 */
const membersAhead = sql<number>`(select count(*)::int from workspace_members o where o.workspace_id = "workspace_members"."workspace_id" and o.user_id <> "workspace_members"."user_id" and (o.role = 'owner' or (o.created_at, o.user_id) < ("workspace_members"."created_at", "workspace_members"."user_id")))`;
const planColumns = { pro: onPro(sql`"workspace_members"."workspace_id"`), ahead: membersAhead };

function withSeat<T extends { role: Role; pro: boolean; ahead: number }>({ pro, ahead, ...row }: T) {
  const plan = plans[pro ? "pro" : "free"];
  const overLimit = row.role !== "owner" && plan.limits.members !== null && ahead >= plan.limits.members;
  return { ...row, role: overLimit ? ("viewer" as const) : row.role, plan: plan.id, overLimit };
}

export function isUniqueViolation(error: unknown, constraint?: string) {
  const cause = (error as { cause?: { code?: string; constraint_name?: string } })?.cause ?? error;
  const pg = cause as { code?: string; constraint_name?: string };
  return pg?.code === "23505" && (!constraint || pg.constraint_name === constraint);
}

export async function appendAudit(
  tx: Transaction,
  entry: { workspaceId: string; actorId: Actor | null; action: string; targetType: string; targetId?: string; metadata?: Record<string, unknown> },
) {
  const { actorId: actor, ...rest } = entry;
  await tx.insert(auditLogs).values({
    ...rest,
    actorId: actorUserId(actor),
    apiKeyId: actor && typeof actor !== "string" ? actor.apiKeyId : null,
    metadata: entry.metadata ?? {},
  });
}

export async function insertWorkspace(input: {
  name: string;
  slug: string;
  productName: string;
  productSlug: string;
  colorMode: "light" | "dark" | "system";
  ownerId: string;
}) {
  return db.transaction(async (tx) => {
    const [workspace] = await tx.insert(workspaces).values({ name: input.name, slug: input.slug }).returning();
    await tx.insert(workspaceMembers).values({ workspaceId: workspace.id, userId: input.ownerId, role: "owner" });
    await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
    await tx.insert(products).values({ workspaceId: workspace.id, name: input.productName, slug: input.productSlug, isDefault: true });
    await tx.insert(themes).values({ workspaceId: workspace.id, colorMode: input.colorMode });
    await tx.insert(categories).values(DEFAULT_CATEGORIES.map((category, position) => ({ ...category, position, workspaceId: workspace.id })));
    await appendAudit(tx, { workspaceId: workspace.id, actorId: input.ownerId, action: "workspace.created", targetType: "workspace", targetId: workspace.id });
    return workspace;
  });
}

/** Every workspace id, for jobs that sweep all tenants (scheduler catch-up, trash purge). */
export async function selectAllWorkspaceIds() {
  const rows = await db.select({ id: workspaces.id }).from(workspaces);
  return rows.map((row) => row.id);
}

export async function findUserEmail(userId: string) {
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  return row?.email ?? null;
}

export async function findWorkspacesForUser(userId: string) {
  return db
    .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaces.name));
}

export async function findMembership(userId: string, where: { slug: string } | { id: string }) {
  const [row] = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      role: workspaceMembers.role,
      requireReview: workspaces.requireReview,
      timezone: workspaces.timezone,
      ...planColumns,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(
      and(
        eq(workspaceMembers.userId, userId),
        "slug" in where ? eq(workspaces.slug, where.slug) : eq(workspaces.id, where.id),
      ),
    )
    .limit(1);
  return row ? withSeat(row) : null;
}

export async function workspaceSlugTaken(slug: string) {
  const [row] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, slug)).limit(1);
  return Boolean(row);
}

export type WorkspaceSettings = { name: string; slug: string; timezone: string; requireReview: boolean };

export async function updateWorkspaceRow(workspaceId: string, actorId: string, values: WorkspaceSettings) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [before] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const [after] = await tx.update(workspaces).set(values).where(eq(workspaces.id, workspaceId)).returning();
    // Record only what changed, so the audit log reads as a list of decisions.
    const changed = (Object.keys(values) as (keyof WorkspaceSettings)[]).filter((key) => before[key] !== values[key]);
    if (changed.length) {
      await appendAudit(tx, {
        workspaceId,
        actorId,
        action: "workspace.settings_changed",
        targetType: "workspace",
        targetId: workspaceId,
        metadata: Object.fromEntries(changed.map((key) => [key, { from: before[key], to: values[key] }])),
      });
    }
    return { before, after };
  });
}

/* ------------------------------------------------------------------ Members */

export async function listMembers(workspaceId: string) {
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email, role: workspaceMembers.role, joinedAt: workspaceMembers.createdAt, ...planColumns })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(users.name));
  // The role on record: admins change that one, whatever the plan allows today.
  return rows.map((row) => ({ ...withSeat(row), role: row.role }));
}

/** Everything a permission check needs: the member's role, as far as the plan allows it, and the workspace's review setting. */
export async function findAccessContext(workspaceId: string, userId: string) {
  const [row] = await db
    .select({ role: workspaceMembers.role, requireReview: workspaces.requireReview, timezone: workspaces.timezone, ...planColumns })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
  return row ? withSeat(row) : null;
}

/** The workspace settings that shape permissions, for callers that are not members (API keys). */
export async function findWorkspacePolicy(workspaceId: string) {
  const [row] = await db.select({ requireReview: workspaces.requireReview, timezone: workspaces.timezone }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row ?? null;
}

/** The role on record. For what someone may do, use findAccessContext. */
export async function findMemberRole(workspaceId: string, userId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
  return row?.role ?? null;
}

export async function setMemberRole(workspaceId: string, actorId: string, userId: string, role: Role, from: Role) {
  await withWorkspace({ workspaceId }, async (tx) => {
    await tx
      .update(workspaceMembers)
      .set({ role })
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
    await appendAudit(tx, { workspaceId, actorId, action: "member.role_changed", targetType: "user", targetId: userId, metadata: { from, to: role } });
  });
}

export async function transferOwnership(workspaceId: string, ownerId: string, newOwnerId: string) {
  await withWorkspace({ workspaceId }, async (tx) => {
    await tx
      .update(workspaceMembers)
      .set({ role: "owner" })
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, newOwnerId)));
    await tx
      .update(workspaceMembers)
      .set({ role: "admin" })
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, ownerId)));
    await appendAudit(tx, { workspaceId, actorId: ownerId, action: "workspace.ownership_transferred", targetType: "user", targetId: newOwnerId });
  });
}

export async function deleteMember(workspaceId: string, actorId: string, userId: string) {
  await withWorkspace({ workspaceId }, async (tx) => {
    await tx.delete(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
    await appendAudit(tx, { workspaceId, actorId, action: "member.removed", targetType: "user", targetId: userId });
  });
}

/* ------------------------------------------------------------------ Invitations */

export async function insertInvitation(input: {
  workspaceId: string;
  email: string;
  role: Role;
  tokenHash: string;
  invitedById: string;
  expiresAt: Date;
}) {
  return withWorkspace({ workspaceId: input.workspaceId }, async (tx) => {
    const [invitation] = await tx.insert(invitations).values(input).returning({ id: invitations.id });
    await appendAudit(tx, {
      workspaceId: input.workspaceId,
      actorId: input.invitedById,
      action: "member.invited",
      targetType: "invitation",
      targetId: invitation.id,
      metadata: { email: input.email, role: input.role },
    });
    return invitation;
  });
}

export async function listOpenInvitations(workspaceId: string) {
  return db
    .select({ id: invitations.id, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt })
    .from(invitations)
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .orderBy(asc(invitations.createdAt));
}

export async function revokeInvitationRow(workspaceId: string, actorId: string, invitationId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const rows = await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.id, invitationId), eq(invitations.workspaceId, workspaceId), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    if (rows.length) await appendAudit(tx, { workspaceId, actorId, action: "member.invitation_revoked", targetType: "invitation", targetId: invitationId });
    return rows.length > 0;
  });
}

export async function findInvitationByTokenHash(tokenHash: string) {
  const [row] = await db
    .select({
      id: invitations.id,
      workspaceId: invitations.workspaceId,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
    })
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .where(eq(invitations.tokenHash, tokenHash))
    .limit(1);
  return row ?? null;
}

export async function acceptInvitationRow(invitationId: string, workspaceId: string, userId: string, role: Role) {
  await withWorkspace({ workspaceId }, async (tx) => {
    await tx
      .insert(workspaceMembers)
      .values({ workspaceId, userId, role })
      .onConflictDoNothing({ target: [workspaceMembers.workspaceId, workspaceMembers.userId] });
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, invitationId));
    await appendAudit(tx, { workspaceId, actorId: userId, action: "member.joined", targetType: "user", targetId: userId, metadata: { role } });
  });
}
