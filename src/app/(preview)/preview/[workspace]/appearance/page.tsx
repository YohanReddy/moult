import type { Metadata } from "next";
import { headers } from "next/headers";
import { PreviewHost } from "@/components/appearance/preview-host";
import { FeedEntry } from "@/components/site/update-views";
import { env } from "@/lib/env";
import { themeStylesheet } from "@/lib/theme/style";
import { requireWorkspace } from "@/server/auth/session";
import { getFeedPage } from "@/server/services/site";
import { getThemeSettings } from "@/server/services/theme";

/** Blocks on the session and theme reads; there is no useful skeleton for a preview frame. */
export const instant = false;

export const metadata: Metadata = { title: "Appearance preview", robots: { index: false, follow: false } };

/** The live preview inside the appearance page. Signed-in owners and admins only. */
export default async function AppearancePreview({ params }: PageProps<"/preview/[workspace]/appearance">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/appearance`);
  const { theme, images, mayHideBadge } = await getThemeSettings(user.id, access.id);
  const [feed, requestHeaders] = await Promise.all([getFeedPage(access.id, {}), headers()]);
  return (
    <PreviewHost name={access.name} badgeHref={env.APP_URL} mayHideBadge={mayHideBadge} nonce={requestHeaders.get("x-nonce") ?? undefined} initial={{ theme, images, stylesheet: themeStylesheet(theme) }}>
      {feed.items.length ? (
        <ol className="flex flex-col">
          {feed.items.slice(0, 4).map((update) => (
            <FeedEntry key={update.slug} update={update} href="#" />
          ))}
        </ol>
      ) : (
        <p className="border-t py-16 text-center text-fg-muted">Published updates appear here.</p>
      )}
    </PreviewHost>
  );
}
