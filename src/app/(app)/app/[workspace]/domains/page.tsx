import type { Metadata } from "next";
import { Globe } from "lucide-react";
import { EmptyState } from "@/components/ui/feedback";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { getSubdirectory, listDomains } from "@/server/services/domains";
import { siteHost, siteUrl } from "@/server/site-url";
import { DomainsManager } from "./domains-manager";
import { SubdirectorySettings } from "./subdirectory-settings";

export const metadata: Metadata = { title: "Domains" };

export default async function DomainsPage({ params }: PageProps<"/app/[workspace]/domains">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/domains`);

  if (!can(access.role, "settings.manage", { requireReview: access.requireReview })) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
        <h1 className="sr-only">Domains</h1>
        <EmptyState icon={<Globe />} title="Only owners and admins can manage domains" description="Ask an owner or admin of this workspace to connect a custom domain." />
      </div>
    );
  }

  const [domains, subdirectory] = await Promise.all([listDomains(user.id, access.id), getSubdirectory(user.id, access.id)]);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Domains</h1>
        <p className="text-sm text-fg-muted">
          Your changelog is always available at <span className="font-medium text-fg">{siteHost(access.slug)}</span>. Connect your own domain and it becomes the main address; the Moult address redirects to it.
        </p>
      </div>
      <DomainsManager
        workspaceSlug={access.slug}
        domains={domains.map((domain) => ({
          ...domain,
          lastCheckedAt: domain.lastCheckedAt?.toISOString() ?? null,
          expiresAt: domain.expiresAt?.toISOString() ?? null,
          activatedAt: domain.activatedAt?.toISOString() ?? null,
        }))}
      />
      <SubdirectorySettings workspaceSlug={access.slug} current={subdirectory} upstream={siteUrl(access.slug)} />
    </div>
  );
}
