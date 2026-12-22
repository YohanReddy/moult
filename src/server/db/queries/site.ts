import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "../client";
import {
  categories,
  collectionUpdates,
  collections,
  domains,
  products,
  slugRedirects,
  tags,
  updateRevisions,
  updateTags,
  updates,
  workspaces,
} from "../schema";
import { withWorkspace } from "../tenant";
import { onPro } from "./plan";

/**
 * Public reads. Only published updates are visible, and their content always comes from the
 * published revision, never from the working copy that editors are changing.
 */

const tenantColumns = {
  id: workspaces.id,
  name: workspaces.name,
  slug: workspaces.slug,
  basePath: workspaces.basePath,
  canonicalOrigin: workspaces.canonicalOrigin,
};

/** The workspace's active custom domain, if any and if its plan includes one. */
const activeDomain = sql<string | null>`(select d.hostname from domains d where d.workspace_id = "workspaces"."id" and d.status = 'active' and ${onPro(sql`d.workspace_id`)} order by d.activated_at limit 1)`;

/**
 * The site behind a connected domain that is not served because the workspace's plan does not
 * include one. Its other address keeps working.
 */
export async function selectPausedDomain(hostname: string) {
  const [row] = await db
    .select({ ...tenantColumns, customDomain: sql<null>`null` })
    .from(domains)
    .innerJoin(workspaces, eq(workspaces.id, domains.workspaceId))
    .where(and(eq(domains.hostname, hostname), eq(domains.status, "active"), sql`not ${onPro(sql`"domains"."workspace_id"`)}`));
  return row ?? null;
}

export async function selectTenant(tenantKey: string) {
  // Subdomain keys are workspace slugs (no dots). Custom domain keys are hostnames.
  if (!tenantKey.includes(".")) {
    const [row] = await db
      .select({ ...tenantColumns, customDomain: activeDomain })
      .from(workspaces)
      .where(eq(workspaces.slug, tenantKey))
      .limit(1);
    return row ?? null;
  }
  const [row] = await db
    .select({ ...tenantColumns, customDomain: activeDomain })
    .from(domains)
    .innerJoin(workspaces, eq(workspaces.id, domains.workspaceId))
    .where(and(eq(domains.hostname, tenantKey), eq(domains.status, "active"), onPro(sql`"domains"."workspace_id"`)))
    .limit(1);
  return row ?? null;
}

/** The tenant of a workspace, for work that starts from the workspace rather than a request's host. */
export async function selectTenantById(workspaceId: string) {
  const [row] = await db
    .select({ ...tenantColumns, customDomain: activeDomain })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row ?? null;
}

export type Tenant = NonNullable<Awaited<ReturnType<typeof selectTenant>>>;

/** The date readers see: the release date when the author set one, else when it went live. */
// Truncated to milliseconds, the precision of a JS Date, so cursors and neighbor keys built from
// returned rows compare exactly.
const displayDate = sql<Date>`date_trunc('milliseconds', coalesce(${updates.releaseDate}::timestamptz, ${updates.publishedAt}))`;
const liveAt = sql<Date>`date_trunc('milliseconds', ${updates.publishedAt})`;

const publishedColumns = {
  id: updates.id,
  slug: updates.slug,
  version: updates.version,
  publishedAt: displayDate.mapWith(updates.publishedAt),
  wentLiveAt: liveAt.mapWith(updates.publishedAt),
  updatedAt: updateRevisions.createdAt,
  title: updateRevisions.title,
  summary: updateRevisions.summary,
  contentMdx: updateRevisions.contentMdx,
  productId: products.id,
  productName: products.name,
  productSlug: products.slug,
  categoryId: categories.id,
  categoryName: categories.name,
  categorySlug: categories.slug,
  categoryColor: categories.color,
};

export type PublishedUpdate = Awaited<ReturnType<typeof selectPublishedUpdate>> & {};

/**
 * What makes an update public: published, not in the trash, and in a product that is not hidden.
 * Every public read uses this, so a draft, an archived or trashed update, or a hidden product's
 * update can never reach the site, search, RSS, the sitemap, OG images or related lists.
 */
function isPublic(workspaceId: string) {
  return and(
    eq(updates.workspaceId, workspaceId),
    eq(updates.status, "published"),
    isNotNull(updates.publishedRevisionId),
    isNotNull(updates.publishedAt),
    isNull(updates.deletedAt),
    eq(products.visibility, "public"),
  );
}

function publishedBase(tx: Parameters<Parameters<typeof withWorkspace>[1]>[0]) {
  return tx
    .select(publishedColumns)
    .from(updates)
    .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
    .innerJoin(products, eq(products.id, updates.productId))
    .leftJoin(categories, eq(categories.id, updates.categoryId));
}

const newestFirst = [desc(displayDate), desc(liveAt), desc(updates.id)];

export type FeedCursor = { date: string; live: string; id: string };

export async function selectFeedPage(
  workspaceId: string,
  opts: { productId?: string; categoryId?: string; cursor?: FeedCursor; limit: number },
) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const where: (SQL | undefined)[] = [isPublic(workspaceId)];
    if (opts.productId) where.push(eq(updates.productId, opts.productId));
    if (opts.categoryId) where.push(eq(updates.categoryId, opts.categoryId));
    if (opts.cursor) {
      where.push(sql`(${displayDate}, ${liveAt}, ${updates.id}) < (${opts.cursor.date}::timestamptz, ${opts.cursor.live}::timestamptz, ${opts.cursor.id}::uuid)`);
    }
    const rows = await publishedBase(tx)
      .where(and(...where))
      .orderBy(...newestFirst)
      .limit(opts.limit + 1);
    const items = rows.slice(0, opts.limit);
    const last = items.at(-1);
    const nextCursor: FeedCursor | null =
      rows.length > opts.limit && last ? { date: last.publishedAt.toISOString(), live: (last.wentLiveAt ?? last.publishedAt).toISOString(), id: last.id } : null;
    return { items, nextCursor };
  });
}

/** Every public update, newest first, for RSS and the sitemap. */
export async function selectAllPublished(workspaceId: string, opts: { productId?: string; limit: number }) {
  return withWorkspace({ workspaceId }, (tx) =>
    publishedBase(tx)
      .where(and(isPublic(workspaceId), opts.productId ? eq(updates.productId, opts.productId) : undefined))
      .orderBy(...newestFirst)
      .limit(opts.limit),
  );
}

export async function selectPublishedUpdate(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await publishedBase(tx)
      .where(and(isPublic(workspaceId), eq(updates.slug, slug)))
      .limit(1);
    if (!row) return null;
    const tagRows = await tx
      .select({ id: tags.id, name: tags.name })
      .from(updateTags)
      .innerJoin(tags, eq(tags.id, updateTags.tagId))
      .where(and(eq(updateTags.workspaceId, workspaceId), eq(updateTags.updateId, row.id)))
      .orderBy(asc(tags.name));
    return { ...row, tags: tagRows };
  });
}

type Anchor = { id: string; publishedAt: Date; wentLiveAt: Date | null; productId: string; version: string | null };

const neighborColumns = { slug: updates.slug, title: updateRevisions.title, version: updates.version };

/** The next newer and older public updates around one update, optionally within its product. */
export async function selectNeighbors(workspaceId: string, anchor: Anchor, opts: { sameProduct: boolean; versionedOnly?: boolean }) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const key = sql`(${anchor.publishedAt.toISOString()}::timestamptz, ${(anchor.wentLiveAt ?? anchor.publishedAt).toISOString()}::timestamptz, ${anchor.id}::uuid)`;
    const scope = and(
      isPublic(workspaceId),
      opts.sameProduct ? eq(updates.productId, anchor.productId) : undefined,
      opts.versionedOnly ? isNotNull(updates.version) : undefined,
    );
    const base = () =>
      tx
        .select(neighborColumns)
        .from(updates)
        .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
        .innerJoin(products, eq(products.id, updates.productId));
    const [older] = await base()
      .where(and(scope, sql`(${displayDate}, ${liveAt}, ${updates.id}) < ${key}`))
      .orderBy(...newestFirst)
      .limit(1);
    const [newer] = await base()
      .where(and(scope, sql`(${displayDate}, ${liveAt}, ${updates.id}) > ${key}`))
      .orderBy(asc(displayDate), asc(liveAt), asc(updates.id))
      .limit(1);
    return { older: older ?? null, newer: newer ?? null };
  });
}

/** Up to `limit` public updates sharing tags, category or product, best match first. */
export async function selectRelated(
  workspaceId: string,
  update: { id: string; productId: string; categoryId: string | null; tagIds: string[] },
  limit = 3,
) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const sharedTags = update.tagIds.length
      ? sql<number>`(select count(*) from update_tags ut where ut.update_id = "updates"."id" and ut.tag_id in (${sql.join(
          update.tagIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )}))`
      : sql<number>`0`;
    const score = sql<number>`(${sharedTags}) * 3 + (case when ${updates.categoryId} = ${update.categoryId} then 2 else 0 end) + (case when ${updates.productId} = ${update.productId} then 1 else 0 end)`;
    return tx
      .select({ slug: updates.slug, title: updateRevisions.title, summary: updateRevisions.summary, publishedAt: displayDate.mapWith(updates.publishedAt), productName: products.name })
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), ne(updates.id, update.id), sql`${score} > 0`))
      .orderBy(desc(score), ...newestFirst)
      .limit(limit);
  });
}

/** Products and categories that have at least one public update: the site's filter options. */
export async function selectSiteFilters(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const visible = (column: SQL) =>
      sql`exists (select 1 from updates u join products p on p.id = u.product_id where ${column} and u.workspace_id = ${workspaceId} and u.status = 'published' and u.published_revision_id is not null and u.published_at is not null and u.deleted_at is null and p.visibility = 'public')`;
    const [productRows, categoryRows] = await Promise.all([
      tx
        .select({ id: products.id, name: products.name, slug: products.slug })
        .from(products)
        .where(and(eq(products.workspaceId, workspaceId), visible(sql`u.product_id = "products"."id"`)))
        .orderBy(desc(products.isDefault), asc(products.name)),
      tx
        .select({ id: categories.id, name: categories.name, slug: categories.slug, color: categories.color })
        .from(categories)
        .where(and(eq(categories.workspaceId, workspaceId), visible(sql`u.category_id = "categories"."id"`)))
        .orderBy(asc(categories.position), asc(categories.name)),
    ]);
    return { products: productRows, categories: categoryRows };
  });
}

/** Products people can choose to hear about: public and not archived, whether or not anything is out yet. */
export async function selectSubscribableProducts(workspaceId: string) {
  return withWorkspace({ workspaceId }, (tx) =>
    tx
      .select({ id: products.id, name: products.name, slug: products.slug })
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), eq(products.visibility, "public"), isNull(products.archivedAt)))
      .orderBy(desc(products.isDefault), asc(products.name)),
  );
}

/** Versions published for one product, newest first, for the version menu. */
export async function selectProductVersions(workspaceId: string, productId: string) {
  return withWorkspace({ workspaceId }, (tx) =>
    tx
      .select({ version: sql<string>`${updates.version}`, slug: updates.slug })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), eq(updates.productId, productId), isNotNull(updates.version)))
      .orderBy(...newestFirst)
      .limit(100),
  );
}

/** Full-text search over published revisions only. */
export async function searchPublished(workspaceId: string, tsquery: string, limit: number) {
  return withWorkspace({ workspaceId }, (tx) => {
    const query = sql`to_tsquery('english', ${tsquery})`;
    return tx
      .select({
        slug: updates.slug,
        title: updateRevisions.title,
        summary: updateRevisions.summary,
        contentMdx: updateRevisions.contentMdx,
        productName: products.name,
        publishedAt: displayDate.mapWith(updates.publishedAt),
      })
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), sql`${updateRevisions.search} @@ ${query}`))
      .orderBy(desc(sql`ts_rank(${updateRevisions.search}, ${query})`), ...newestFirst)
      .limit(limit);
  });
}

/** A collection and its public updates in the editor's order. Null when none of its updates is public. */
export async function selectPublicCollection(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [collection] = await tx
      .select({ id: collections.id, name: collections.name, slug: collections.slug, description: collections.description })
      .from(collections)
      .where(and(eq(collections.workspaceId, workspaceId), eq(collections.slug, slug)));
    if (!collection) return null;
    const items = await publishedBase(tx)
      .innerJoin(collectionUpdates, eq(collectionUpdates.updateId, updates.id))
      .where(and(isPublic(workspaceId), eq(collectionUpdates.collectionId, collection.id)))
      .orderBy(asc(collectionUpdates.position));
    return items.length ? { ...collection, items } : null;
  });
}

/** Slugs of collections with at least one public update, for the sitemap and the proxy check. */
export async function selectPublicCollectionSlugs(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const rows = await tx
      .selectDistinct({ slug: collections.slug, updatedAt: collections.updatedAt })
      .from(collections)
      .innerJoin(collectionUpdates, eq(collectionUpdates.collectionId, collections.id))
      .innerJoin(updates, eq(updates.id, collectionUpdates.updateId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(eq(collections.workspaceId, workspaceId), isPublic(workspaceId)));
    return rows;
  });
}

/** Existence only, for the request-time 404 check in proxy.ts. */
export async function publishedUpdateExists(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ id: updates.id })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), eq(updates.slug, slug)))
      .limit(1);
    return Boolean(row);
  });
}

export async function publicCollectionExists(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ id: collections.id })
      .from(collections)
      .innerJoin(collectionUpdates, eq(collectionUpdates.collectionId, collections.id))
      .innerJoin(updates, eq(updates.id, collectionUpdates.updateId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(eq(collections.workspaceId, workspaceId), eq(collections.slug, slug), isPublic(workspaceId)))
      .limit(1);
    return Boolean(row);
  });
}

/** Where an old update or product slug points now, if anywhere. */
export async function selectRedirectTarget(workspaceId: string, kind: "update" | "product", fromSlug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [redirect] = await tx
      .select({ targetId: slugRedirects.targetId })
      .from(slugRedirects)
      .where(and(eq(slugRedirects.workspaceId, workspaceId), eq(slugRedirects.kind, kind), eq(slugRedirects.fromSlug, fromSlug)));
    if (!redirect) return null;
    if (kind === "product") {
      const [product] = await tx
        .select({ slug: products.slug })
        .from(products)
        .where(and(eq(products.workspaceId, workspaceId), eq(products.id, redirect.targetId), eq(products.visibility, "public")));
      return product?.slug ?? null;
    }
    const [update] = await tx
      .select({ slug: updates.slug })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), eq(updates.id, redirect.targetId)));
    return update?.slug ?? null;
  });
}

export async function selectProductBySlug(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ id: products.id, name: products.name, slug: products.slug })
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), eq(products.slug, slug), eq(products.visibility, "public")));
    return row ?? null;
  });
}

export async function selectCategoryBySlug(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ id: categories.id, name: categories.name, slug: categories.slug })
      .from(categories)
      .where(and(eq(categories.workspaceId, workspaceId), eq(categories.slug, slug)));
    return row ?? null;
  });
}

/** An update readers can see, by its address or its id. For attributing visits: anything else is not counted. */
export async function selectPublicUpdateRef(workspaceId: string, by: { slug: string } | { id: string }) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ id: updates.id, productId: updates.productId })
      .from(updates)
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), "slug" in by ? eq(updates.slug, by.slug) : eq(updates.id, by.id)))
      .limit(1);
    return row ?? null;
  });
}
