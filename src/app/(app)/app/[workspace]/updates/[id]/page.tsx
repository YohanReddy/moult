import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { atLeast } from "@/lib/roles";
import { requireWorkspace } from "@/server/auth/session";
import { siteUrl } from "@/server/site-url";
import { getUpdate, listRevisions } from "@/server/services/updates";
import { UpdateEditor } from "./update-editor";

export const metadata: Metadata = { title: "Edit update" };

export default async function UpdateEditorPage({ params }: PageProps<"/app/[workspace]/updates/[id]">) {
  const { workspace: slug, id } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates/${id}`);
  const update = await getUpdate(user.id, access.id, id);
  if (!update) notFound();
  const revisions = await listRevisions(user.id, access.id, id);

  return (
    <UpdateEditor
      // A restore or publish re-renders this page; the key keeps editor state unless the server copy moved on.
      key={update.id}
      workspaceSlug={access.slug}
      canEdit={atLeast(access.role, "editor")}
      siteUrl={siteUrl(access.slug)}
      update={{
        id: update.id,
        title: update.title,
        slug: update.slug,
        summary: update.summary,
        contentMdx: update.contentMdx,
        status: update.status,
        productName: update.productName,
        publishedAt: update.publishedAt?.toISOString() ?? null,
        updatedAt: update.updatedAt.toISOString(),
      }}
      published={update.published}
      revisions={revisions.map((revision) => ({
        id: revision.id,
        reason: revision.reason,
        title: revision.title,
        authorName: revision.authorName,
        createdAt: revision.createdAt.toISOString(),
      }))}
    />
  );
}
