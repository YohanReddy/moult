import type { Metadata } from "next";
import { Globe } from "lucide-react";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { EmptyState } from "@/components/ui/feedback";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { plans } from "@/server/billing/plans";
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

  const hasDomains = plans[access.plan].limits.domains > 0;
  const [domains, subdirectory] = await Promise.all([listDomains(user.id, access.id), getSubdirectory(user.id, access.id)]);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Domains</h1>
        <p className="text-sm text-fg-muted">
          Your changelog is always available at <span className="font-medium text-fg">{siteHost(access.slug)}</span>. Connect your own domain and it becomes the main address; the Moult address redirects to it.
        </p>
      </div>
      {hasDomains ? null : (
        <PlanNotice>
          {domains.length ? `Your plan no longer includes a custom domain, so ${domains[0].hostname} does not show your changelog. It connects again by itself when you upgrade.` : "Custom domains are part of the Pro plan."}
        </PlanNotice>
      )}
      <DomainsManager
        available={hasDomains}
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
