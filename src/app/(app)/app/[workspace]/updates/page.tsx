import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { getAiState } from "@/server/services/ai";
import { listCategories, listProducts, listTags } from "@/server/services/taxonomy";
import { listUpdates, type UpdateListQuery } from "@/server/services/updates";
import { getMembers } from "@/server/services/workspaces";
import { UpdatesList } from "./updates-list";

export const metadata: Metadata = { title: "Updates" };

const KEYS = ["view", "product", "category", "tag", "author", "from", "to", "q", "sort", "dir", "cursor"] as const;

export default async function UpdatesPage({ params, searchParams }: PageProps<"/app/[workspace]/updates">) {
  const { workspace: slug } = await params;
  const raw = await searchParams;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates`);

  const query: UpdateListQuery = {};
  for (const key of KEYS) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query[key] = first;
  }

  const [page, products, categories, tags, { members }, aiState] = await Promise.all([
    listUpdates(user.id, access.id, query),
    listProducts(user.id, access.id),
    listCategories(user.id, access.id),
    listTags(user.id, access.id),
    getMembers(user.id, access.id),
    getAiState(access.id),
  ]);

  return (
    <UpdatesList
      workspaceSlug={access.slug}
      canEdit={can(access.role, "update.edit", { requireReview: access.requireReview })}
      canUseAi={aiState === "on" && can(access.role, "ai.use", { requireReview: access.requireReview })}
      query={query}
      counts={page.counts}
      nextCursor={page.nextCursor}
      items={page.items.map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        status: row.status,
        version: row.version,
        trashed: Boolean(row.deletedAt),
        productId: row.productId,
        productName: row.productName,
        categoryName: row.categoryName,
        categoryColor: row.categoryColor,
        tags: row.tags,
        authorName: row.authorName,
        hasUnpublishedChanges: row.hasUnpublishedChanges,
        date: (row.scheduledFor ?? row.publishedAt ?? row.updatedAt).toISOString(),
      }))}
      products={products.filter((product) => !product.archivedAt).map(({ id, name }) => ({ id, name }))}
      allProducts={products.map(({ id, name }) => ({ id, name }))}
      categories={categories.map(({ id, name, color }) => ({ id, name, color }))}
      tags={tags.map(({ id, name }) => ({ id, name }))}
      authors={members.map(({ userId, name }) => ({ id: userId, name }))}
    />
  );
}
