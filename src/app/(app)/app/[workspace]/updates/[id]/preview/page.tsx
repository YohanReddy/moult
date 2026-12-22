import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFrame } from "@/components/site/site-frame";
import { UpdateArticle } from "@/components/site/update-views";
import { parseMdx } from "@moult/mdx";
import { requireWorkspace } from "@/server/auth/session";
import { getSiteTheme } from "@/server/services/site";
import { getUpdate } from "@/server/services/updates";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

export default async function PreviewPage({ params }: PageProps<"/app/[workspace]/updates/[id]/preview">) {
  const { workspace: slug, id } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates/${id}/preview`);
  const update = await getUpdate(user.id, access.id, id);
  if (!update) notFound();
  const parsed = parseMdx(update.contentMdx);
  const site = await getSiteTheme(access.id);
  const editorHref = `/app/${access.slug}/updates/${id}`;

  return (
    <div className="flex min-h-dvh flex-col">
      <div role="status" className="sticky top-0 z-30 flex items-center justify-center gap-3 bg-fg px-4 py-2 text-sm text-canvas">
        <span>Preview of the current draft. Visitors cannot see this page.</span>
        <a href={editorHref} className="font-medium underline underline-offset-2">
          Back to editor
        </a>
      </div>
      <SiteFrame name={access.name} homeHref={editorHref} theme={site.theme} images={site.images} stylesheet={site.stylesheet} badgeHref={env.APP_URL}>
        <UpdateArticle
          update={{ ...update, publishedAt: update.publishedAt ?? new Date(), tree: parsed.ok ? parsed.tree : null }}
          homeHref={editorHref}
          hrefFor={() => editorHref}
        />
      </SiteFrame>
    </div>
  );
}
