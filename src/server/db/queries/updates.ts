import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import type { UpdateStatus } from "@/lib/workflow";
import type { Transaction } from "../client";
import { categories, products, tags, updateRevisions, updates, updateTags, users } from "../schema";
import { recordSlugChange } from "./redirects";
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

const tagNames = sql<string[]>`coalesce((
  select array_agg(t.name order by t.name) from ${updateTags} ut
  join ${tags} t on t.id = ut.tag_id
  where ut.update_id = ${updates.id}
), '{}')`;

/** The date shown in lists: when it went (or goes) live, else when it was last edited. */
const displayDate = sql<Date>`coalesce(${updates.publishedAt}, ${updates.scheduledFor}, ${updates.updatedAt})`;

/* ------------------------------------------------------------------ Listing */

export type UpdateSort = "updated" | "date" | "title";
export type ListFilters = {
  view: UpdateStatus | "all" | "trash";
  productId?: string;
  categoryId?: string;
  tagId?: string;
  authorId?: string;
  from?: string; // yyyy-mm-dd, inclusive, on the display date
  to?: string;
  q?: string;
  sort: UpdateSort;
  dir: "asc" | "desc";
  cursor?: { value: string; id: string };
  limit: number;
};

function sortColumn(sort: UpdateSort): SQL {
  if (sort === "title") return sql`lower(${updates.title})`;
  if (sort === "date") return displayDate;
  return sql`${updates.updatedAt}`;
}

export async function selectUpdatePage(ctx: Ctx, filters: ListFilters) {
  const where: SQL[] = [eq(updates.workspaceId, ctx.workspaceId)];
  if (filters.view === "trash") where.push(isNotNull(updates.deletedAt));
  else {
    where.push(isNull(updates.deletedAt));
    if (filters.view !== "all") where.push(eq(updates.status, filters.view));
  }
  if (filters.productId) where.push(eq(updates.productId, filters.productId));
  if (filters.categoryId) where.push(eq(updates.categoryId, filters.categoryId));
  if (filters.authorId) where.push(eq(updates.authorId, filters.authorId));
  if (filters.tagId) {
    where.push(sql`exists (select 1 from ${updateTags} ut where ut.update_id = "updates"."id" and ut.tag_id = ${filters.tagId})`);
  }
  if (filters.from) where.push(sql`${displayDate} >= ${filters.from}::date`);
  if (filters.to) where.push(sql`${displayDate} < (${filters.to}::date + 1)`);
  if (filters.q) where.push(sql`${updates.search} @@ websearch_to_tsquery('english', ${filters.q})`);

  const column = sortColumn(filters.sort);
  if (filters.cursor) {
    const value = filters.sort === "title" ? sql`${filters.cursor.value}` : sql`${filters.cursor.value}::timestamptz`;
    const op = filters.dir === "desc" ? sql`<` : sql`>`;
    where.push(sql`(${column}, ${updates.id}) ${op} (${value}, ${filters.cursor.id}::uuid)`);
  }
  const order = filters.dir === "desc" ? [desc(column), desc(updates.id)] : [asc(column), asc(updates.id)];

  const rows = await withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: updates.id,
        title: updates.title,
        slug: updates.slug,
        status: updates.status,
        version: updates.version,
        publishedAt: updates.publishedAt,
        scheduledFor: updates.scheduledFor,
        updatedAt: updates.updatedAt,
        deletedAt: updates.deletedAt,
        authorId: updates.authorId,
        authorName: users.name,
        productId: updates.productId,
        productName: products.name,
        categoryName: categories.name,
        categoryColor: categories.color,
        tags: tagNames,
        hasUnpublishedChanges,
        sortValue: sql<string>`(${column})::text`,
      })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .leftJoin(categories, eq(categories.id, updates.categoryId))
      .leftJoin(users, eq(users.id, updates.authorId))
      .where(and(...where))
      .orderBy(...order)
      .limit(filters.limit + 1),
  );
  const items = rows.slice(0, filters.limit);
  const last = items.at(-1);
  const nextCursor = rows.length > filters.limit && last ? { value: last.sortValue, id: last.id } : null;
  return { items: items.map(({ sortValue, ...item }) => item), nextCursor };
}

/** Counts per view, for the tabs. */
export async function countByView(ctx: Ctx) {
  const rows = await withWorkspace(ctx, (tx) =>
    tx
      .select({
        status: updates.status,
        trashed: sql<boolean>`${updates.deletedAt} is not null`,
        count: sql<number>`count(*)::int`,
      })
      .from(updates)
      .where(eq(updates.workspaceId, ctx.workspaceId))
      .groupBy(updates.status, sql`${updates.deletedAt} is not null`),
  );
  const counts: Record<UpdateStatus | "all" | "trash", number> = { all: 0, draft: 0, in_review: 0, scheduled: 0, published: 0, archived: 0, trash: 0 };
  for (const row of rows) {
    if (row.trashed) counts.trash += row.count;
    else {
      counts[row.status] += row.count;
      counts.all += row.count;
    }
  }
  return counts;
}

/* ------------------------------------------------------------------ Single update */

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
        version: updates.version,
        releaseDate: updates.releaseDate,
        publishedAt: updates.publishedAt,
        scheduledFor: updates.scheduledFor,
        reviewNote: updates.reviewNote,
        deletedAt: updates.deletedAt,
        updatedAt: updates.updatedAt,
        productId: updates.productId,
        productName: products.name,
        categoryId: updates.categoryId,
        authorId: updates.authorId,
        authorName: users.name,
        tags: tagNames,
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

/** Status and trash state only, for permission checks before a write. */
export async function selectUpdateState(ctx: Ctx, ids: string[]) {
  if (!ids.length) return [];
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updates.id, status: updates.status, deletedAt: updates.deletedAt, title: updates.title, contentMdx: updates.contentMdx })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), inArray(updates.id, ids))),
  );
}

/* ------------------------------------------------------------------ Drafts */

async function defaultProductId(tx: Transaction, workspaceId: string) {
  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.workspaceId, workspaceId), eq(products.isDefault, true)))
    .limit(1);
  if (!product) throw new Error("Workspace has no default product");
  return product.id;
}

export async function insertDraft(ctx: Ctx, authorId: string, values: { title: string; slug: string; contentMdx: string }) {
  return withWorkspace(ctx, async (tx) => {
    const productId = await defaultProductId(tx, ctx.workspaceId);
    const [row] = await tx
      .insert(updates)
      .values({ workspaceId: ctx.workspaceId, productId, authorId, ...values })
      .returning({ id: updates.id });
    return row;
  });
}

export type DraftValues = {
  title: string;
  slug: string;
  summary: string;
  contentMdx: string;
  productId: string;
  categoryId: string | null;
  authorId: string | null;
  version: string | null;
  releaseDate: string | null;
  tags: string[];
};

/** Creates missing tags by slug and returns the ids of all of them. */
async function upsertTags(tx: Transaction, workspaceId: string, list: { name: string; slug: string }[]) {
  if (!list.length) return [];
  await tx.insert(tags).values(list.map((tag) => ({ workspaceId, ...tag }))).onConflictDoNothing();
  const rows = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.workspaceId, workspaceId), inArray(tags.slug, list.map((tag) => tag.slug))));
  return rows.map((row) => row.id);
}

export async function writeDraft(ctx: Ctx, actorId: string, id: string, values: DraftValues, tagList: { name: string; slug: string }[]) {
  return withWorkspace(ctx, async (tx) => {
    const { tags, ...columns } = values;
    const [before] = await tx
      .select({ slug: updates.slug, publishedAt: updates.publishedAt })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)));
    const [row] = await tx
      .update(updates)
      .set(columns)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), isNull(updates.deletedAt)))
      .returning({ id: updates.id, updatedAt: updates.updatedAt });
    if (!row) return null;
    // Only an update that has been public has links worth keeping.
    if (before?.publishedAt && before.slug !== values.slug) {
      await recordSlugChange(tx, { workspaceId: ctx.workspaceId, kind: "update", targetId: id, from: before.slug, to: values.slug });
    }

    const tagIds = await upsertTags(tx, ctx.workspaceId, tagList);
    await tx.delete(updateTags).where(and(eq(updateTags.workspaceId, ctx.workspaceId), eq(updateTags.updateId, id)));
    if (tagIds.length) {
      await tx.insert(updateTags).values(tagIds.map((tagId) => ({ workspaceId: ctx.workspaceId, updateId: id, tagId })));
    }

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

/* ------------------------------------------------------------------ Status changes */

export type StatusChange = {
  transition: string;
  from: UpdateStatus;
  to: UpdateStatus;
  note?: string | null;
  scheduledFor?: Date | null;
};

/**
 * Applies a status change that the service already validated. Re-checks `from` under a row lock,
 * so two people acting at once cannot both win. Returns null when the update changed meanwhile.
 * `actorId` is null when the scheduler publishes.
 */
export async function applyStatusChange(ctx: Ctx, actorId: string | null, id: string, change: StatusChange) {
  return withWorkspace(ctx, async (tx) => {
    const [current] = await tx
      .select()
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), isNull(updates.deletedAt)))
      .for("update");
    if (!current || current.status !== change.from) return null;

    const set: Partial<typeof updates.$inferInsert> = { status: change.to };
    if (change.to === "published") {
      const [revision] = await tx
        .insert(updateRevisions)
        .values({ workspaceId: ctx.workspaceId, updateId: id, authorId: actorId, reason: "publish", ...pick(current) })
        .returning({ id: updateRevisions.id });
      set.publishedRevisionId = revision.id;
      set.publishedAt = current.publishedAt ?? new Date();
      set.scheduledFor = null;
      set.reviewNote = null;
    }
    if (change.to === "scheduled") {
      set.scheduledFor = change.scheduledFor ?? null;
      set.reviewNote = null;
    }
    if (change.to === "in_review") set.reviewNote = null;
    if (change.transition === "request_changes") set.reviewNote = change.note ?? null;
    if (change.transition === "unschedule") set.scheduledFor = null;
    // Leaving the site: drop the published pointer so nothing public can still read it.
    if (change.from === "published" && change.to !== "published") {
      set.publishedRevisionId = null;
      set.publishedAt = change.to === "archived" ? current.publishedAt : null;
    }

    const [row] = await tx
      .update(updates)
      .set(set)
      .where(eq(updates.id, id))
      .returning({ id: updates.id, slug: updates.slug, status: updates.status, scheduledFor: updates.scheduledFor });
    await appendAudit(tx, {
      workspaceId: ctx.workspaceId,
      actorId,
      action: `update.${change.transition}`,
      targetType: "update",
      targetId: id,
      metadata: {
        title: current.title,
        from: change.from,
        to: change.to,
        ...(change.note ? { note: change.note } : {}),
        ...(change.scheduledFor ? { scheduledFor: change.scheduledFor.toISOString() } : {}),
      },
    });
    return row;
  });
}

/* ------------------------------------------------------------------ Trash */

export async function setTrashed(ctx: Ctx, actorId: string, id: string, trashed: boolean) {
  return withWorkspace(ctx, async (tx) => {
    const [current] = await tx
      .select({ status: updates.status, title: updates.title, deletedAt: updates.deletedAt })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)))
      .for("update");
    if (!current || Boolean(current.deletedAt) === trashed) return null;
    const set: Partial<typeof updates.$inferInsert> = trashed
      ? // Trash takes an update off the site and out of the schedule. Restoring brings it back as a draft.
        { deletedAt: new Date(), status: "draft", publishedRevisionId: null, publishedAt: null, scheduledFor: null }
      : { deletedAt: null };
    const [row] = await tx.update(updates).set(set).where(eq(updates.id, id)).returning({ id: updates.id, slug: updates.slug });
    await appendAudit(tx, {
      workspaceId: ctx.workspaceId,
      actorId,
      action: trashed ? "update.trashed" : "update.untrashed",
      targetType: "update",
      targetId: id,
      metadata: { title: current.title, from: current.status },
    });
    return row;
  });
}

/** Permanently deletes updates trashed before `before`. Run by the purge job. */
export async function purgeTrashed(ctx: Ctx, before: Date) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx
      .delete(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), isNotNull(updates.deletedAt), lt(updates.deletedAt, before)))
      .returning({ id: updates.id, title: updates.title });
    for (const row of rows) {
      await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: null, action: "update.purged", targetType: "update", targetId: row.id, metadata: { title: row.title } });
    }
    return rows.length;
  });
}

/* ------------------------------------------------------------------ Duplicate */

export async function duplicateRow(ctx: Ctx, actorId: string, id: string, slug: string) {
  return withWorkspace(ctx, async (tx) => {
    const [source] = await tx
      .select()
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), isNull(updates.deletedAt)));
    if (!source) return null;
    const [copy] = await tx
      .insert(updates)
      .values({
        workspaceId: ctx.workspaceId,
        productId: source.productId,
        categoryId: source.categoryId,
        authorId: actorId,
        title: `${source.title} (copy)`.slice(0, 160),
        slug,
        summary: source.summary,
        contentMdx: source.contentMdx,
        version: source.version,
      })
      .returning({ id: updates.id });
    const sourceTags = await tx.select({ tagId: updateTags.tagId }).from(updateTags).where(eq(updateTags.updateId, id));
    if (sourceTags.length) {
      await tx.insert(updateTags).values(sourceTags.map(({ tagId }) => ({ workspaceId: ctx.workspaceId, updateId: copy.id, tagId })));
    }
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "update.duplicated", targetType: "update", targetId: copy.id, metadata: { from: id } });
    return copy;
  });
}

/* ------------------------------------------------------------------ Bulk field changes */

export async function setUpdateField(
  ctx: Ctx,
  actorId: string,
  id: string,
  change: { productId: string } | { categoryId: string | null } | { addTagId: string } | { removeTagId: string },
) {
  return withWorkspace(ctx, async (tx) => {
    const [current] = await tx
      .select({ id: updates.id })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id), isNull(updates.deletedAt)));
    if (!current) return false;
    if ("productId" in change) await tx.update(updates).set({ productId: change.productId }).where(eq(updates.id, id));
    if ("categoryId" in change) await tx.update(updates).set({ categoryId: change.categoryId }).where(eq(updates.id, id));
    if ("addTagId" in change) {
      await tx.insert(updateTags).values({ workspaceId: ctx.workspaceId, updateId: id, tagId: change.addTagId }).onConflictDoNothing();
    }
    if ("removeTagId" in change) {
      await tx.delete(updateTags).where(and(eq(updateTags.updateId, id), eq(updateTags.tagId, change.removeTagId)));
    }
    return true;
  });
}

/* ------------------------------------------------------------------ Revisions */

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

export async function selectRevisionContents(ctx: Ctx, updateId: string, ids: string[]) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updateRevisions.id, title: updateRevisions.title, summary: updateRevisions.summary, contentMdx: updateRevisions.contentMdx, createdAt: updateRevisions.createdAt })
      .from(updateRevisions)
      .where(and(eq(updateRevisions.workspaceId, ctx.workspaceId), eq(updateRevisions.updateId, updateId), inArray(updateRevisions.id, ids))),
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
    const [row] = await tx
      .update(updates)
      .set(values)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, updateId), isNull(updates.deletedAt)))
      .returning({ id: updates.id });
    if (!row) return null;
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

/* ------------------------------------------------------------------ Scheduler */

/** Scheduled updates due at `now`, for the scheduler's catch-up sweep. */
export async function selectDueScheduled(ctx: Ctx, now: Date) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updates.id, scheduledFor: updates.scheduledFor })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.status, "scheduled"), isNull(updates.deletedAt), lte(updates.scheduledFor, now))),
  );
}

export async function selectScheduledState(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({ status: updates.status, scheduledFor: updates.scheduledFor, deletedAt: updates.deletedAt })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, id)));
    return row ?? null;
  });
}
