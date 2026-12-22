import "server-only";
import { and, asc, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import type { Actor } from "@/server/actor";
import type { Transaction } from "../client";
import { assets, categories, collections, collectionUpdates, products, tags, updates, updateTags } from "../schema";
import { recordSlugChange } from "./redirects";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };

/* ------------------------------------------------------------------ Products */

const productUpdateCount = sql<number>`(select count(*)::int from ${updates} u where u.product_id = "products"."id" and u.deleted_at is null)`;

export async function selectProducts(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        description: products.description,
        accentColor: products.accentColor,
        visibility: products.visibility,
        isDefault: products.isDefault,
        archivedAt: products.archivedAt,
        logoAssetId: products.logoAssetId,
        logoKey: assets.storageKey,
        updateCount: productUpdateCount,
      })
      .from(products)
      .leftJoin(assets, eq(assets.id, products.logoAssetId))
      .where(eq(products.workspaceId, ctx.workspaceId))
      .orderBy(sql`${products.archivedAt} is not null`, sql`${products.isDefault} desc`, asc(products.name)),
  );
}

export async function selectProductState(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({ id: products.id, name: products.name, isDefault: products.isDefault, archivedAt: products.archivedAt, updateCount: productUpdateCount })
      .from(products)
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id)));
    return row ?? null;
  });
}

export type ProductValues = {
  name: string;
  slug: string;
  description: string;
  accentColor: string | null;
  visibility: "public" | "hidden";
  logoAssetId: string | null;
};

export async function insertProduct(ctx: Ctx, actorId: Actor, values: ProductValues) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(products).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: products.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "product.created", targetType: "product", targetId: row.id, metadata: { name: values.name } });
    return row;
  });
}

export async function updateProductRow(ctx: Ctx, actorId: Actor, id: string, values: ProductValues) {
  return withWorkspace(ctx, async (tx) => {
    const [before] = await tx.select({ slug: products.slug }).from(products).where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id)));
    const [row] = await tx
      .update(products)
      .set(values)
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id)))
      .returning({ id: products.id });
    if (row && before && before.slug !== values.slug) {
      await recordSlugChange(tx, { workspaceId: ctx.workspaceId, kind: "product", targetId: id, from: before.slug, to: values.slug });
    }
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "product.updated", targetType: "product", targetId: id, metadata: { name: values.name } });
    return row ?? null;
  });
}

export async function setProductArchived(ctx: Ctx, actorId: Actor, id: string, archived: boolean) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(products)
      .set({ archivedAt: archived ? new Date() : null })
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id), eq(products.isDefault, false)))
      .returning({ id: products.id, name: products.name });
    if (row) {
      await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: archived ? "product.archived" : "product.unarchived", targetType: "product", targetId: id, metadata: { name: row.name } });
    }
    return row ?? null;
  });
}

export async function makeDefaultProduct(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [target] = await tx
      .select({ id: products.id, archivedAt: products.archivedAt })
      .from(products)
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id)))
      .for("update");
    if (!target || target.archivedAt) return false;
    await tx.update(products).set({ isDefault: false }).where(and(eq(products.workspaceId, ctx.workspaceId), ne(products.id, id)));
    await tx.update(products).set({ isDefault: true }).where(eq(products.id, id));
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "product.made_default", targetType: "product", targetId: id });
    return true;
  });
}

/** Deletes a product without updates. The foreign key refuses it otherwise (RESTRICT). */
export async function deleteProductRow(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(products)
      .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id), eq(products.isDefault, false)))
      .returning({ id: products.id, name: products.name });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "product.deleted", targetType: "product", targetId: id, metadata: { name: row.name } });
    return row ?? null;
  });
}

/* ------------------------------------------------------------------ Categories */

export async function selectCategories(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        color: categories.color,
        position: categories.position,
        defaultKey: categories.defaultKey,
        updateCount: sql<number>`(select count(*)::int from ${updates} u where u.category_id = "categories"."id" and u.deleted_at is null)`,
      })
      .from(categories)
      .where(eq(categories.workspaceId, ctx.workspaceId))
      .orderBy(asc(categories.position), asc(categories.name)),
  );
}

export async function insertCategory(ctx: Ctx, actorId: Actor, values: { name: string; slug: string; color: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [{ last }] = await tx.select({ last: max(categories.position) }).from(categories).where(eq(categories.workspaceId, ctx.workspaceId));
    const [row] = await tx
      .insert(categories)
      .values({ workspaceId: ctx.workspaceId, ...values, position: (last ?? -1) + 1 })
      .returning({ id: categories.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "category.created", targetType: "category", targetId: row.id, metadata: { name: values.name } });
    return row;
  });
}

export async function updateCategoryRow(ctx: Ctx, actorId: Actor, id: string, values: { name: string; slug: string; color: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(categories)
      .set(values)
      .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, id)))
      .returning({ id: categories.id });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "category.updated", targetType: "category", targetId: id, metadata: values });
    return row ?? null;
  });
}

/** Custom categories only; defaults have a default_key and are kept. Their updates lose the category. */
export async function deleteCategoryRow(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(categories)
      .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, id), isNull(categories.defaultKey)))
      .returning({ id: categories.id, name: categories.name });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "category.deleted", targetType: "category", targetId: id, metadata: { name: row.name } });
    return row ?? null;
  });
}

async function writePositions(tx: Transaction, table: typeof categories, workspaceId: string, ids: string[]) {
  for (const [position, id] of ids.entries()) {
    await tx.update(table).set({ position }).where(and(eq(table.workspaceId, workspaceId), eq(table.id, id)));
  }
}

export async function reorderCategoryRows(ctx: Ctx, actorId: Actor, ids: string[]) {
  return withWorkspace(ctx, async (tx) => {
    const existing = await tx.select({ id: categories.id }).from(categories).where(eq(categories.workspaceId, ctx.workspaceId));
    const known = new Set(existing.map((row) => row.id));
    if (ids.length !== known.size || !ids.every((id) => known.has(id))) return false;
    await writePositions(tx, categories, ctx.workspaceId, ids);
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "category.reordered", targetType: "category" });
    return true;
  });
}

/* ------------------------------------------------------------------ Tags */

export async function selectTags(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        updateCount: sql<number>`(select count(*)::int from ${updateTags} ut join ${updates} u on u.id = ut.update_id where ut.tag_id = "tags"."id" and u.deleted_at is null)`,
      })
      .from(tags)
      .where(eq(tags.workspaceId, ctx.workspaceId))
      .orderBy(asc(tags.name)),
  );
}

export async function selectTagIds(ctx: Ctx, ids: string[]) {
  if (!ids.length) return [];
  return withWorkspace(ctx, (tx) =>
    tx.select({ id: tags.id, name: tags.name }).from(tags).where(and(eq(tags.workspaceId, ctx.workspaceId), inArray(tags.id, ids))),
  );
}

export async function insertTag(ctx: Ctx, actorId: Actor, values: { name: string; slug: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(tags).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: tags.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "tag.created", targetType: "tag", targetId: row.id, metadata: { name: values.name } });
    return row;
  });
}

export async function renameTagRow(ctx: Ctx, actorId: Actor, id: string, values: { name: string; slug: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(tags)
      .set(values)
      .where(and(eq(tags.workspaceId, ctx.workspaceId), eq(tags.id, id)))
      .returning({ id: tags.id });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "tag.renamed", targetType: "tag", targetId: id, metadata: values });
    return row ?? null;
  });
}

/** Moves every use of `sourceId` to `targetId`, then deletes the source tag. */
export async function mergeTagRows(ctx: Ctx, actorId: Actor, sourceId: string, targetId: string) {
  return withWorkspace(ctx, async (tx) => {
    const found = await tx
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(and(eq(tags.workspaceId, ctx.workspaceId), inArray(tags.id, [sourceId, targetId])));
    if (found.length !== 2) return null;
    await tx.execute(sql`
      insert into ${updateTags} (workspace_id, update_id, tag_id)
      select workspace_id, update_id, ${targetId}::uuid from ${updateTags}
      where workspace_id = ${ctx.workspaceId}::uuid and tag_id = ${sourceId}::uuid
      on conflict do nothing`);
    await tx.delete(tags).where(and(eq(tags.workspaceId, ctx.workspaceId), eq(tags.id, sourceId)));
    const source = found.find((tag) => tag.id === sourceId);
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "tag.merged", targetType: "tag", targetId, metadata: { from: source?.name } });
    return true;
  });
}

export async function deleteTagRow(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(tags)
      .where(and(eq(tags.workspaceId, ctx.workspaceId), eq(tags.id, id)))
      .returning({ id: tags.id, name: tags.name });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "tag.deleted", targetType: "tag", targetId: id, metadata: { name: row.name } });
    return row ?? null;
  });
}

/* ------------------------------------------------------------------ Collections */

export async function selectCollections(ctx: Ctx) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: collections.id,
        name: collections.name,
        slug: collections.slug,
        description: collections.description,
        updateCount: sql<number>`(select count(*)::int from ${collectionUpdates} cu where cu.collection_id = "collections"."id")`,
      })
      .from(collections)
      .where(eq(collections.workspaceId, ctx.workspaceId))
      .orderBy(asc(collections.name)),
  );
}

export async function selectCollection(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [collection] = await tx
      .select({ id: collections.id, name: collections.name, slug: collections.slug, description: collections.description })
      .from(collections)
      .where(and(eq(collections.workspaceId, ctx.workspaceId), eq(collections.id, id)));
    if (!collection) return null;
    const items = await tx
      .select({ id: updates.id, title: updates.title, status: updates.status, deletedAt: updates.deletedAt, position: collectionUpdates.position })
      .from(collectionUpdates)
      .innerJoin(updates, eq(updates.id, collectionUpdates.updateId))
      .where(and(eq(collectionUpdates.workspaceId, ctx.workspaceId), eq(collectionUpdates.collectionId, id)))
      .orderBy(asc(collectionUpdates.position));
    return { ...collection, items };
  });
}

export async function insertCollection(ctx: Ctx, actorId: Actor, values: { name: string; slug: string; description: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(collections).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: collections.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "collection.created", targetType: "collection", targetId: row.id, metadata: { name: values.name } });
    return row;
  });
}

export async function updateCollectionRow(ctx: Ctx, actorId: Actor, id: string, values: { name: string; slug: string; description: string }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(collections)
      .set(values)
      .where(and(eq(collections.workspaceId, ctx.workspaceId), eq(collections.id, id)))
      .returning({ id: collections.id });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "collection.updated", targetType: "collection", targetId: id, metadata: { name: values.name } });
    return row ?? null;
  });
}

export async function deleteCollectionRow(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(collections)
      .where(and(eq(collections.workspaceId, ctx.workspaceId), eq(collections.id, id)))
      .returning({ id: collections.id, name: collections.name });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "collection.deleted", targetType: "collection", targetId: id, metadata: { name: row.name } });
    return row ?? null;
  });
}

/** Appends updates to the end of a collection. Updates already in it keep their place. */
export async function addToCollection(ctx: Ctx, collectionId: string, updateIds: string[]) {
  return withWorkspace(ctx, async (tx) => {
    const [collection] = await tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.workspaceId, ctx.workspaceId), eq(collections.id, collectionId)));
    if (!collection) return null;
    const valid = await tx
      .select({ id: updates.id })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), inArray(updates.id, updateIds), isNull(updates.deletedAt)));
    const [{ last }] = await tx.select({ last: max(collectionUpdates.position) }).from(collectionUpdates).where(eq(collectionUpdates.collectionId, collectionId));
    let position = (last ?? -1) + 1;
    const values = updateIds
      .filter((id) => valid.some((row) => row.id === id))
      .map((updateId) => ({ workspaceId: ctx.workspaceId, collectionId, updateId, position: position++ }));
    if (values.length) await tx.insert(collectionUpdates).values(values).onConflictDoNothing();
    return values.length;
  });
}

export async function removeFromCollection(ctx: Ctx, collectionId: string, updateId: string) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx
      .delete(collectionUpdates)
      .where(and(eq(collectionUpdates.workspaceId, ctx.workspaceId), eq(collectionUpdates.collectionId, collectionId), eq(collectionUpdates.updateId, updateId)))
      .returning({ updateId: collectionUpdates.updateId });
    return rows.length > 0;
  });
}

/** Rewrites positions in the given order. `ids` must be exactly the collection's current members. */
export async function reorderCollectionRows(ctx: Ctx, collectionId: string, ids: string[]) {
  return withWorkspace(ctx, async (tx) => {
    const members = await tx
      .select({ updateId: collectionUpdates.updateId })
      .from(collectionUpdates)
      .where(and(eq(collectionUpdates.workspaceId, ctx.workspaceId), eq(collectionUpdates.collectionId, collectionId)));
    const known = new Set(members.map((row) => row.updateId));
    if (ids.length !== known.size || !ids.every((id) => known.has(id))) return false;
    for (const [position, updateId] of ids.entries()) {
      await tx
        .update(collectionUpdates)
        .set({ position })
        .where(and(eq(collectionUpdates.collectionId, collectionId), eq(collectionUpdates.updateId, updateId)));
    }
    return true;
  });
}

/* ------------------------------------------------------------------ Lookups used by the update service */

export async function selectUpdateFieldTargets(ctx: Ctx, ids: { productId?: string; categoryId?: string | null }) {
  return withWorkspace(ctx, async (tx) => {
    const [product] = ids.productId
      ? await tx
          .select({ id: products.id, archivedAt: products.archivedAt })
          .from(products)
          .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, ids.productId)))
      : [];
    const [category] = ids.categoryId
      ? await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, ids.categoryId)))
      : [];
    return { product: product ?? null, category: category ?? null };
  });
}

