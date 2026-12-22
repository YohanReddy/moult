import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { siteLocation, absoluteUrl } from "@/server/site-url";
import type { Transaction } from "../client";
import { categories, products, tags, updateRevisions, updates, updateTags, users, workspaces } from "../schema";

/**
 * An update as the API and webhooks show it. One definition, so an event payload and a GET response
 * for the same update always match (the contract is in src/server/api/contracts.ts).
 */
export async function selectUpdateResources(tx: Transaction, workspaceId: string, ids: string[]) {
  if (!ids.length) return [];
  const [address] = await tx
    .select({
      slug: workspaces.slug,
      basePath: workspaces.basePath,
      canonicalOrigin: workspaces.canonicalOrigin,
      customDomain: sql<string | null>`(select d.hostname from domains d where d.workspace_id = "workspaces"."id" and d.status = 'active' order by d.activated_at limit 1)`,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const location = siteLocation(address);
  const rows = await tx
    .select({
      id: updates.id,
      title: updates.title,
      slug: updates.slug,
      summary: updates.summary,
      content: updates.contentMdx,
      status: updates.status,
      product: { id: products.id, name: products.name, slug: products.slug },
      productVisibility: products.visibility,
      category: { id: categories.id, name: categories.name, slug: categories.slug },
      tags: sql<string[]>`coalesce((
        select array_agg(t.name order by t.name) from ${updateTags} ut join ${tags} t on t.id = ut.tag_id
        where ut.update_id = "updates"."id"), '{}')`,
      version: updates.version,
      releaseDate: updates.releaseDate,
      author: { id: users.id, name: users.name },
      publishedAt: updates.publishedAt,
      scheduledFor: updates.scheduledFor,
      createdAt: updates.createdAt,
      updatedAt: updates.updatedAt,
      hasUnpublishedChanges: sql<boolean>`("updates"."status" = 'published' and exists (
        select 1 from ${updateRevisions} r where r.id = "updates"."published_revision_id"
          and (r.title <> "updates"."title" or r.summary <> "updates"."summary" or r.content_mdx <> "updates"."content_mdx")))`,
    })
    .from(updates)
    .innerJoin(products, eq(products.id, updates.productId))
    .leftJoin(categories, eq(categories.id, updates.categoryId))
    .leftJoin(users, eq(users.id, updates.authorId))
    .where(and(eq(updates.workspaceId, workspaceId), inArray(updates.id, ids)));
  const resources = rows.map(({ productVisibility, ...row }) => ({
    ...row,
    url: row.status === "published" && productVisibility === "public" ? absoluteUrl(location, `/${row.slug}`) : null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    scheduledFor: row.scheduledFor?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export type UpdateResource = Awaited<ReturnType<typeof selectUpdateResources>>[number];
