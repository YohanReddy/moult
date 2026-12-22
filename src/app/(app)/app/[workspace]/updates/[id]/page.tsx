import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { availableTransitions, isLive } from "@/lib/workflow";
import { requireWorkspace } from "@/server/auth/session";
import { siteUrl } from "@/server/site-url";
import { listCategories, listProducts, listTags } from "@/server/services/taxonomy";
import { getUpdate, listRevisions } from "@/server/services/updates";
import { getUpdateEmailState } from "@/server/services/email-publishing";
import { getMembers } from "@/server/services/workspaces";
import { UpdateEditor } from "./update-editor";

export const metadata: Metadata = { title: "Edit update" };

export default async function UpdateEditorPage({ params }: PageProps<"/app/[workspace]/updates/[id]">) {
  const { workspace: slug, id } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates/${id}`);
  const update = await getUpdate(user.id, access.id, id);
  if (!update) notFound();
  const [revisions, products, categories, tags, { members }, email] = await Promise.all([
    listRevisions(user.id, access.id, id),
    listProducts(user.id, access.id),
    listCategories(user.id, access.id),
    listTags(user.id, access.id),
    getMembers(user.id, access.id),
    getUpdateEmailState(user.id, access.id, update),
  ]);

  const trashed = Boolean(update.deletedAt);
  const ctx = { requireReview: access.requireReview, live: isLive(update.status) };
  // The UI only offers what the server would allow; the server checks again on every action.
  const transitions = trashed ? [] : availableTransitions(update.status).filter((t) => can(access.role, `update.${t}`, ctx));

  return (
    <UpdateEditor
      // A restore or status change re-renders this page; the key keeps editor state for the same update.
      key={update.id}
      workspaceSlug={access.slug}
      siteUrl={siteUrl(access.slug)}
      timezone={access.timezone}
      requireReview={access.requireReview}
      permissions={{
        edit: !trashed && update.status !== "archived" && can(access.role, "update.edit", ctx),
        trash: !trashed && can(access.role, "update.trash", ctx),
        untrash: trashed && can(access.role, "update.untrash", ctx),
        duplicate: can(access.role, "update.duplicate", ctx),
        transitions,
      }}
      update={{
        id: update.id,
        title: update.title,
        slug: update.slug,
        summary: update.summary,
        contentMdx: update.contentMdx,
        status: update.status,
        trashed,
        productId: update.productId,
        categoryId: update.categoryId,
        authorId: update.authorId,
        version: update.version,
        releaseDate: update.releaseDate,
        tags: update.tags,
        reviewNote: update.reviewNote,
        publishedAt: update.publishedAt?.toISOString() ?? null,
        scheduledFor: update.scheduledFor?.toISOString() ?? null,
        updatedAt: update.updatedAt.toISOString(),
        source: update.source,
      }}
      email={email}
      canManageSettings={can(access.role, "settings.manage", ctx)}
      published={update.published}
      revisions={revisions.map((revision) => ({
        id: revision.id,
        reason: revision.reason,
        title: revision.title,
        authorName: revision.authorName,
        createdAt: revision.createdAt.toISOString(),
      }))}
      // Archived products stay listed only when this update is already in one.
      products={products
        .filter((product) => !product.archivedAt || product.id === update.productId)
        .map(({ id: productId, name, archivedAt }) => ({ id: productId, name: archivedAt ? `${name} (archived)` : name }))}
      categories={categories.map(({ id: categoryId, name, color }) => ({ id: categoryId, name, color }))}
      tagSuggestions={tags.map((tag) => tag.name)}
      authors={members.map(({ userId, name }) => ({ id: userId, name }))}
    />
  );
}
