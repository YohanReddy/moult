import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { getCollection } from "@/server/services/taxonomy";
import { CollectionEditor } from "./collection-editor";

export const metadata: Metadata = { title: "Collection" };

export default async function CollectionPage({ params }: PageProps<"/app/[workspace]/collections/[id]">) {
  const { workspace: slug, id } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/collections/${id}`);
  const collection = await getCollection(user.id, access.id, id);
  if (!collection) notFound();
  return (
    <CollectionEditor
      key={collection.id}
      workspaceSlug={access.slug}
      canManage={can(access.role, "collections.manage", { requireReview: access.requireReview })}
      collection={{
        id: collection.id,
        name: collection.name,
        slug: collection.slug,
        description: collection.description,
        items: collection.items.map((item) => ({ id: item.id, title: item.title, status: item.status, trashed: Boolean(item.deletedAt) })),
      }}
    />
  );
}
