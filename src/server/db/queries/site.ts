import "server-only";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../client";
import { domains, products, themes, updateRevisions, updates, workspaces } from "../schema";
import { withWorkspace } from "../tenant";

/**
 * Public reads. Only published updates are visible, and their content always comes from the
 * published revision, never from the working copy that editors are changing.
 */

export async function selectTenant(tenantKey: string) {
  // Subdomain keys are workspace slugs (no dots). Custom domain keys are hostnames (Phase 3).
  if (!tenantKey.includes(".")) {
    const [row] = await db
      .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug })
      .from(workspaces)
      .where(eq(workspaces.slug, tenantKey))
      .limit(1);
    return row ?? null;
  }
  const [row] = await db
    .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug })
    .from(domains)
    .innerJoin(workspaces, eq(workspaces.id, domains.workspaceId))
    .where(and(eq(domains.hostname, tenantKey), eq(domains.status, "active")))
    .limit(1);
  return row ?? null;
}

const publishedColumns = {
  slug: updates.slug,
  // The date readers see: the release date when the author set one, else when it went live.
  publishedAt: sql<Date>`coalesce(${updates.releaseDate}::timestamptz, ${updates.publishedAt})`.mapWith(updates.publishedAt),
  updatedAt: updateRevisions.createdAt,
  title: updateRevisions.title,
  summary: updateRevisions.summary,
  contentMdx: updateRevisions.contentMdx,
  productName: products.name,
};

export async function selectPublishedUpdates(workspaceId: string) {
  return withWorkspace({ workspaceId }, (tx) =>
    tx
      .select(publishedColumns)
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), isNotNull(updates.publishedAt)))
      .orderBy(desc(sql`coalesce(${updates.releaseDate}::timestamptz, ${updates.publishedAt})`), desc(updates.publishedAt))
      .limit(200),
  );
}

export async function selectPublishedUpdate(workspaceId: string, slug: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx
      .select(publishedColumns)
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .innerJoin(products, eq(products.id, updates.productId))
      .where(and(isPublic(workspaceId), eq(updates.slug, slug)))
      .limit(1);
    return row ?? null;
  });
}

/**
 * What makes an update public: published, not in the trash, and in a product that is not hidden.
 * Every public read uses this, so a draft, an archived or trashed update, or a hidden product's
 * update can never reach the site, RSS or the sitemap.
 */
function isPublic(workspaceId: string) {
  return and(
    eq(updates.workspaceId, workspaceId),
    eq(updates.status, "published"),
    isNotNull(updates.publishedRevisionId),
    isNull(updates.deletedAt),
    eq(products.visibility, "public"),
  );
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

export async function selectSiteColorMode(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx.select({ colorMode: themes.colorMode }).from(themes).where(eq(themes.workspaceId, workspaceId));
    return row?.colorMode ?? "light";
  });
}
