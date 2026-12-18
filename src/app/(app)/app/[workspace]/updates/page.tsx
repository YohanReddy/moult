import type { Metadata } from "next";
import { atLeast } from "@/lib/roles";
import { requireWorkspace } from "@/server/auth/session";
import { siteUrl } from "@/server/site-url";
import { listUpdates } from "@/server/services/updates";
import { UpdatesTable } from "./updates-table";

export const metadata: Metadata = { title: "Updates" };

export default async function UpdatesPage({ params }: PageProps<"/app/[workspace]/updates">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates`);
  const rows = await listUpdates(user.id, access.id);
  return (
    <UpdatesTable
      workspaceSlug={access.slug}
      siteUrl={siteUrl(access.slug)}
      canEdit={atLeast(access.role, "editor")}
      updates={rows.map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        status: row.status,
        productName: row.productName,
        authorName: row.authorName,
        hasUnpublishedChanges: row.hasUnpublishedChanges,
        date: (row.publishedAt ?? row.updatedAt).toISOString(),
      }))}
    />
  );
}
