import "server-only";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../client";
import { githubEvents, githubInstallations, githubRepositories, products } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };
export type Repository = { id: number; fullName: string };

export async function selectInstallations(workspaceId: string) {
  return db
    .select({ id: githubInstallations.id, installationId: githubInstallations.installationId, accountLogin: githubInstallations.accountLogin, repositories: githubInstallations.repositories, suspendedAt: githubInstallations.suspendedAt })
    .from(githubInstallations)
    .where(eq(githubInstallations.workspaceId, workspaceId))
    .orderBy(asc(githubInstallations.accountLogin));
}

export async function selectLinkedInstallationIds(installationIds: number[]) {
  if (!installationIds.length) return [];
  const rows = await db.select({ id: githubInstallations.installationId }).from(githubInstallations).where(inArray(githubInstallations.installationId, installationIds));
  return rows.map((row) => row.id);
}

export async function selectFollowedRepositories(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: githubRepositories.id,
        installationId: githubRepositories.installationId,
        repositoryId: githubRepositories.repositoryId,
        fullName: githubRepositories.fullName,
        productId: githubRepositories.productId,
        onRelease: githubRepositories.onRelease,
        onPullRequest: githubRepositories.onPullRequest,
      })
      .from(githubRepositories)
      .where(eq(githubRepositories.workspaceId, ctx.workspaceId))
      .orderBy(asc(githubRepositories.fullName)),
  );
}

/** Links an installation, or refreshes the one already linked here. Returns null when another workspace has it. */
export async function upsertInstallation(ctx: Ctx, userId: string, values: { installationId: number; accountLogin: string; repositories: Repository[] }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .insert(githubInstallations)
      .values({ workspaceId: ctx.workspaceId, ...values })
      .onConflictDoUpdate({
        target: githubInstallations.installationId,
        set: { accountLogin: values.accountLogin, repositories: values.repositories },
        setWhere: eq(githubInstallations.workspaceId, ctx.workspaceId),
      })
      .returning({ id: githubInstallations.id, inserted: sql<boolean>`xmax = 0` });
    if (!row) return null;
    if (row.inserted) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "github.connected", targetType: "github", targetId: row.id, metadata: { name: values.accountLogin } });
    return row;
  });
}

export async function deleteInstallation(ctx: Ctx, userId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.delete(githubInstallations).where(and(eq(githubInstallations.workspaceId, ctx.workspaceId), eq(githubInstallations.id, id))).returning({ accountLogin: githubInstallations.accountLogin });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "github.disconnected", targetType: "github", targetId: id, metadata: { name: row.accountLogin } });
    return row ?? null;
  });
}

type Following = { productId: string; onRelease: boolean; onPullRequest: boolean };

/** Returns null when the product is not in this workspace. */
export async function upsertFollowedRepository(ctx: Ctx, userId: string, installationId: string, repository: Repository, following: Following) {
  return withWorkspace(ctx, async (tx) => {
    const [product] = await tx.select({ id: products.id }).from(products).where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, following.productId)));
    if (!product) return null;
    const values = { installationId, fullName: repository.fullName, ...following };
    const [row] = await tx
      .insert(githubRepositories)
      .values({ workspaceId: ctx.workspaceId, repositoryId: repository.id, ...values })
      .onConflictDoUpdate({ target: [githubRepositories.workspaceId, githubRepositories.repositoryId], set: values })
      .returning({ id: githubRepositories.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "github.repository_followed", targetType: "github", targetId: row.id, metadata: { name: repository.fullName } });
    return row;
  });
}

export async function deleteFollowedRepository(ctx: Ctx, userId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.delete(githubRepositories).where(and(eq(githubRepositories.workspaceId, ctx.workspaceId), eq(githubRepositories.id, id))).returning({ fullName: githubRepositories.fullName });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "github.repository_unfollowed", targetType: "github", targetId: id, metadata: { name: row.fullName } });
    return row ?? null;
  });
}

/* ------------------------------------------------------------------ Events from GitHub */

/** False when this delivery was handled before. */
export async function claimGithubEvent(deliveryId: string) {
  const rows = await db.insert(githubEvents).values({ deliveryId }).onConflictDoNothing().returning({ id: githubEvents.deliveryId });
  return rows.length > 0;
}

/** Forgets a delivery that could not be handled, so sending it again works. */
export async function releaseGithubEvent(deliveryId: string) {
  await db.delete(githubEvents).where(eq(githubEvents.deliveryId, deliveryId));
}

export async function purgeGithubEvents(before: Date) {
  await db.delete(githubEvents).where(lt(githubEvents.receivedAt, before));
}

export async function selectInstallation(installationId: number) {
  const [row] = await db.select({ id: githubInstallations.id, workspaceId: githubInstallations.workspaceId }).from(githubInstallations).where(eq(githubInstallations.installationId, installationId));
  return row ?? null;
}

export async function removeInstallation(installationId: number) {
  await db.delete(githubInstallations).where(eq(githubInstallations.installationId, installationId));
}

export async function setInstallationSuspended(installationId: number, suspendedAt: Date | null) {
  await db.update(githubInstallations).set({ suspendedAt }).where(eq(githubInstallations.installationId, installationId));
}

/** Drops repositories GitHub says the app can no longer see. */
export async function removeInstallationRepositories(ctx: Ctx, id: string, repositoryIds: number[]) {
  if (!repositoryIds.length) return;
  await withWorkspace(ctx, async (tx) => {
    await tx.delete(githubRepositories).where(and(eq(githubRepositories.workspaceId, ctx.workspaceId), eq(githubRepositories.installationId, id), inArray(githubRepositories.repositoryId, repositoryIds)));
    const [row] = await tx.select({ repositories: githubInstallations.repositories }).from(githubInstallations).where(eq(githubInstallations.id, id)).for("update");
    if (row) await tx.update(githubInstallations).set({ repositories: row.repositories.filter((repository) => !repositoryIds.includes(repository.id)) }).where(eq(githubInstallations.id, id));
  });
}

/** The followed repository an event is about, with its name brought up to date. */
export async function selectEventRepository(ctx: Ctx, installationId: string, repository: Repository) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(githubRepositories)
      .set({ fullName: repository.fullName })
      .where(and(eq(githubRepositories.workspaceId, ctx.workspaceId), eq(githubRepositories.installationId, installationId), eq(githubRepositories.repositoryId, repository.id)))
      .returning({ productId: githubRepositories.productId, onRelease: githubRepositories.onRelease, onPullRequest: githubRepositories.onPullRequest });
    return row ?? null;
  });
}
