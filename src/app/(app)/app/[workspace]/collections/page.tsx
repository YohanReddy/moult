import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { listCollections } from "@/server/services/taxonomy";
import { CollectionsList } from "./collections-list";

export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsPage({ params }: PageProps<"/app/[workspace]/collections">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/collections`);
  const collections = await listCollections(user.id, access.id);
  return (
    <CollectionsList
      workspaceSlug={access.slug}
      canManage={can(access.role, "collections.manage", { requireReview: access.requireReview })}
      collections={collections.map(({ id, name, slug: collectionSlug, description, updateCount }) => ({ id, name, slug: collectionSlug, description, updateCount }))}
    />
  );
}
