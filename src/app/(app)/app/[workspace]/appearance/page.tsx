import type { Metadata } from "next";
import { Paintbrush } from "lucide-react";
import { AppearanceEditor } from "@/components/appearance/appearance-editor";
import { EmptyState } from "@/components/ui/feedback";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { getTenant } from "@/server/services/site";
import { getThemeSettings } from "@/server/services/theme";
import { absoluteUrl } from "@/server/site-url";

export const metadata: Metadata = { title: "Appearance" };

export default async function AppearancePage({ params }: PageProps<"/app/[workspace]/appearance">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/appearance`);

  if (!can(access.role, "settings.manage", { requireReview: access.requireReview })) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
        <h1 className="sr-only">Appearance</h1>
        <EmptyState icon={<Paintbrush />} title="Only owners and admins can change the site’s appearance" description="Ask an owner or admin of this workspace if something on the public site should look different." />
      </div>
    );
  }

  const [{ theme, images, mayHideBadge }, tenant] = await Promise.all([getThemeSettings(user.id, access.id), getTenant(access.slug)]);
  const strip = (image: (typeof images)["logoLight"]) => (image ? { id: image.id, url: image.url, width: image.width, height: image.height } : null);

  return (
    <div className="flex flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Appearance</h1>
        <p className="text-sm text-fg-muted">How your public changelog looks. Changes show in the preview right away and go live when you save.</p>
      </div>
      <AppearanceEditor
        workspaceSlug={access.slug}
        siteName={access.name}
        siteUrl={tenant ? absoluteUrl(tenant.location, "/") : "/"}
        initialTheme={theme}
        mayHideBadge={mayHideBadge}
        initialImages={{ logoLight: strip(images.logoLight), logoDark: strip(images.logoDark), favicon: strip(images.favicon), ogImage: strip(images.ogImage) }}
      />
    </div>
  );
}
