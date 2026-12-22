import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { UpdateStatus } from "@/lib/workflow";
import { db } from "../client";
import { categories, products, tags, updateRevisions, updates, updateTags, users, workspaceMembers, workspaces } from "../schema";
import { withWorkspace } from "../tenant";
import { recordSlugChange } from "./redirects";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };
type Text = { title: string; summary: string; contentMdx: string };

export async function selectWorkspaceName(workspaceId: string) {
  const [row] = await db.select({ name: workspaces.name, slug: workspaces.slug }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row;
}

/** Every update that is not in the trash, with the names files use instead of ids. */
export async function selectUpdatesForExport(ctx: Ctx, productId?: string) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: updates.id,
        title: updates.title,
        slug: updates.slug,
        summary: updates.summary,
        contentMdx: updates.contentMdx,
        status: updates.status,
        version: updates.version,
        releaseDate: updates.releaseDate,
        publishedAt: updates.publishedAt,
        scheduledFor: updates.scheduledFor,
        product: products.slug,
        category: categories.slug,
        author: users.email,
        tags: sql<string[]>`coalesce((select array_agg(t.name order by t.name) from ${updateTags} ut join ${tags} t on t.id = ut.tag_id where ut.update_id = "updates"."id"), '{}')`,
        liveTitle: updateRevisions.title,
        liveSummary: updateRevisions.summary,
        liveContentMdx: updateRevisions.contentMdx,
      })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .leftJoin(categories, eq(categories.id, updates.categoryId))
      .leftJoin(users, eq(users.id, updates.authorId))
      .leftJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .where(and(eq(updates.workspaceId, ctx.workspaceId), isNull(updates.deletedAt), productId ? eq(updates.productId, productId) : undefined))
      .orderBy(asc(updates.createdAt), asc(updates.id)),
  );
}

export async function selectUpdatesBySlug(ctx: Ctx, slugs: string[]) {
  if (!slugs.length) return [];
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updates.id, slug: updates.slug, status: updates.status, publishedAt: updates.publishedAt, deletedAt: updates.deletedAt })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), inArray(updates.slug, slugs))),
  );
}

export async function selectMemberIdsByEmail(workspaceId: string) {
  const rows = await db.select({ id: users.id, email: users.email }).from(workspaceMembers).innerJoin(users, eq(users.id, workspaceMembers.userId)).where(eq(workspaceMembers.workspaceId, workspaceId));
  return new Map(rows.map((row) => [row.email.toLowerCase(), row.id]));
}

export type ImportedUpdate = Text & {
  slug: string;
  productId: string;
  categoryId: string | null;
  authorId: string | null;
  version: string | null;
  releaseDate: string | null;
  status: UpdateStatus;
  publishedAt: Date | null;
  scheduledFor: Date | null;
  tags: { name: string; slug: string }[];
  /** Edits of a published update that are not live yet. */
  pending: Text | null;
};

/**
 * Writes one imported update, new or over an existing one. Goes past the status workflow on
 * purpose: an import restores a state, dates included, rather than walking through it. Sends no
 * webhook events (D45). Returns null when the existing update changed hands meanwhile.
 */
export async function writeImportedUpdate(ctx: Ctx, userId: string, existingId: string | null, input: ImportedUpdate) {
  return withWorkspace(ctx, async (tx) => {
    const { tags: tagList, pending, title, summary, contentMdx, ...columns } = input;
    const live = { title, summary, contentMdx };
    const working = pending ?? live;
    let id = existingId;
    if (id) {
      const [before] = await tx.select().from(updates).where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), isNull(updates.deletedAt))).for("update");
      if (!before) return null;
      // What the import replaces stays in the history.
      await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId: id, authorId: before.authorId, reason: "autosave", title: before.title, summary: before.summary, contentMdx: before.contentMdx });
      await tx.update(updates).set({ ...columns, ...working, publishedRevisionId: null }).where(eq(updates.id, id));
      if (before.publishedAt && before.slug !== columns.slug) await recordSlugChange(tx, { workspaceId: ctx.workspaceId, kind: "update", targetId: id, from: before.slug, to: columns.slug });
    } else {
      const [row] = await tx.insert(updates).values({ workspaceId: ctx.workspaceId, ...columns, ...working }).returning({ id: updates.id });
      id = row.id;
    }
    const [revision] = await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId: id, authorId: userId, reason: "import", ...live }).returning({ id: updateRevisions.id });
    if (columns.status === "published") await tx.update(updates).set({ publishedRevisionId: revision.id }).where(eq(updates.id, id));

    await tx.delete(updateTags).where(and(eq(updateTags.workspaceId, ctx.workspaceId), eq(updateTags.updateId, id)));
    if (tagList.length) {
      await tx.insert(tags).values(tagList.map((tag) => ({ workspaceId: ctx.workspaceId, ...tag }))).onConflictDoNothing();
      const rows = await tx.select({ id: tags.id }).from(tags).where(and(eq(tags.workspaceId, ctx.workspaceId), inArray(tags.slug, tagList.map((tag) => tag.slug))));
      const updateId = id;
      await tx.insert(updateTags).values(rows.map((row) => ({ workspaceId: ctx.workspaceId, updateId, tagId: row.id })));
    }
    return { id };
  });
}

export async function auditTransfer(ctx: Ctx, userId: string, action: "content.exported" | "content.imported", metadata: Record<string, unknown>) {
  await withWorkspace(ctx, (tx) => appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action, targetType: "content", metadata }));
}
