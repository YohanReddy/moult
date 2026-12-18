import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { listTags } from "@/server/services/taxonomy";
import { TagsManager } from "./tags-manager";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage({ params }: PageProps<"/app/[workspace]/tags">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/tags`);
  const tags = await listTags(user.id, access.id);
  return (
    <TagsManager
      workspaceSlug={access.slug}
      canManage={can(access.role, "tags.manage", { requireReview: access.requireReview })}
      tags={tags.map(({ id, name, slug: tagSlug, updateCount }) => ({ id, name, slug: tagSlug, updateCount }))}
    />
  );
}
