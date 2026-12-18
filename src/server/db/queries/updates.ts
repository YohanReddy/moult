import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { products, updateRevisions, updates, users } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

const AUTOSAVE_SNAPSHOT_MS = 10 * 60 * 1000;

type Ctx = { workspaceId: string };

/** True when the working copy differs from what is live. */
const hasUnpublishedChanges = sql<boolean>`(
  ${updates.status} = 'published' and exists (
    select 1 from ${updateRevisions} r
    where r.id = ${updates.publishedRevisionId}
      and (r.title <> ${updates.title} or r.summary <> ${updates.summary} or r.content_mdx <> ${updates.contentMdx})
  )
)`;

export async function selectUpdates(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: updates.id,
        title: updates.title,
        slug: updates.slug,
        status: updates.status,
        publishedAt: updates.publishedAt,
        updatedAt: updates.updatedAt,
        authorName: users.name,
        productName: products.name,
        hasUnpublishedChanges,
      })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .leftJoin(users, eq(users.id, updates.authorId))
      .where(eq(updates.workspaceId, ctx.workspaceId))
      .orderBy(desc(updates.updatedAt)),
  );
}

export async function selectUpdate(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({
        id: updates.id,
        title: updates.title,
        slug: updates.slug,
        summary: updates.summary,
        contentMdx: updates.contentMdx,
        status: updates.status,
        publishedAt: updates.publishedAt,
        updatedAt: updates.updatedAt,
        productName: products.name,
        authorName: users.name,
        hasUnpublishedChanges,
      })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .leftJoin(users, eq(users.id, updates.authorId))
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)))
      .limit(1);
    return row ?? null;
  });
}

export async function insertDraft(ctx: Ctx, authorId: string, values: { title: string; slug: string; contentMdx: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [product] = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.isDefault, true)))
      .limit(1);
    if (!product) throw new Error("Workspace has no default product");
    const [row] = await tx
      .insert(updates)
      .values({ workspaceId: ctx.workspaceId, productId: product.id, authorId, ...values })
      .returning({ id: updates.id });
    return row;
  });
}

export async function writeDraft(
  ctx: Ctx,
  actorId: string,
  id: string,
  values: { title: string; slug: string; summary: string; contentMdx: string },
) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(updates)
      .set(values)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)))
      .returning({ id: updates.id, updatedAt: updates.updatedAt });
    if (!row) return null;

    // Keep a snapshot at most every ten minutes of editing, so history stays readable.
    const [latest] = await tx
      .select({ createdAt: updateRevisions.createdAt, contentMdx: updateRevisions.contentMdx, title: updateRevisions.title })
      .from(updateRevisions)
      .where(and(eq(updateRevisions.workspaceId, ctx.workspaceId), eq(updateRevisions.updateId, id)))
      .orderBy(desc(updateRevisions.createdAt))
      .limit(1);
    const changed = !latest || latest.contentMdx !== values.contentMdx || latest.title !== values.title;
    const stale = !latest || Date.now() - latest.createdAt.getTime() > AUTOSAVE_SNAPSHOT_MS;
    if (changed && stale) {
      await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId: id, authorId: actorId, reason: "autosave", ...pick(values) });
    }
    return row;
  });
}

function pick(values: { title: string; summary: string; contentMdx: string }) {
  return { title: values.title, summary: values.summary, contentMdx: values.contentMdx };
}

export async function markPublished(ctx: Ctx, actorId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [current] = await tx
      .select()
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)))
      .for("update");
    if (!current) return null;
    const [revision] = await tx
      .insert(updateRevisions)
      .values({ workspaceId: ctx.workspaceId, updateId: id, authorId: actorId, reason: "publish", ...pick(current) })
      .returning({ id: updateRevisions.id });
    const [row] = await tx
      .update(updates)
      .set({ status: "published", publishedRevisionId: revision.id, publishedAt: current.publishedAt ?? new Date() })
      .where(eq(updates.id, id))
      .returning({ slug: updates.slug, publishedAt: updates.publishedAt });
    await appendAudit(tx, {
      workspaceId: ctx.workspaceId,
      actorId,
      action: current.status === "published" ? "update.republished" : "update.published",
      targetType: "update",
      targetId: id,
      metadata: { from: current.status },
    });
    return row;
  });
}

export async function markUnpublished(ctx: Ctx, actorId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(updates)
      .set({ status: "draft", publishedRevisionId: null, publishedAt: null })
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), eq(updates.status, "published")))
      .returning({ id: updates.id });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "update.unpublished", targetType: "update", targetId: id });
    return Boolean(row);
  });
}

export async function removeUpdate(ctx: Ctx, actorId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)))
      .returning({ id: updates.id, title: updates.title, status: updates.status });
    if (row) {
      await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "update.deleted", targetType: "update", targetId: id, metadata: { title: row.title, status: row.status } });
    }
    return row ?? null;
  });
}

export async function selectRevisions(ctx: Ctx, updateId: string) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updateRevisions.id, title: updateRevisions.title, reason: updateRevisions.reason, createdAt: updateRevisions.createdAt, authorName: users.name })
      .from(updateRevisions)
      .leftJoin(users, eq(users.id, updateRevisions.authorId))
      .where(and(eq(updateRevisions.workspaceId, ctx.workspaceId), eq(updateRevisions.updateId, updateId)))
      .orderBy(desc(updateRevisions.createdAt))
      .limit(100),
  );
}

export async function restoreRevisionRow(ctx: Ctx, actorId: string, updateId: string, revisionId: string) {
  return withWorkspace(ctx, async (tx) => {
    const [revision] = await tx
      .select()
      .from(updateRevisions)
      .where(and(eq(updateRevisions.workspaceId, ctx.workspaceId), eq(updateRevisions.updateId, updateId), eq(updateRevisions.id, revisionId)));
    if (!revision) return null;
    const values = pick(revision);
    await tx.update(updates).set(values).where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, updateId)));
    await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId, authorId: actorId, reason: "restore", ...values });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "update.revision_restored", targetType: "update", targetId: updateId, metadata: { revisionId } });
    return values;
  });
}

export async function selectPublishedSnapshot(ctx: Ctx, updateId: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({ title: updateRevisions.title, summary: updateRevisions.summary, contentMdx: updateRevisions.contentMdx })
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, updateId)));
    return row ?? null;
  });
}
