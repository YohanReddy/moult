import type { Metadata } from "next";
import { GitPullRequest } from "lucide-react";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { buttonClasses } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/feedback";
import { cn } from "@/lib/cn";
import { plans } from "@/server/billing/plans";
import { getGithubSettings } from "@/server/services/github";
import { listProducts } from "@/server/services/taxonomy";
import { requireDeveloper } from "../access";
import { PageHeader } from "../page-header";
import { GithubManager } from "./github-manager";

export const metadata: Metadata = { title: "GitHub" };

const NOTICES: Record<string, { text: string; good?: true }> = {
  connected: { text: "GitHub is connected. Choose which repositories to follow.", good: true },
  requested: { text: "An owner of your GitHub organization has to approve the app. Once they have, come back and choose “I already installed it”.", good: true },
  none: { text: "GitHub shows no installation of the app that you can access. Install it first with Connect GitHub." },
  several: { text: "The app is installed on several of your accounts. Use Connect GitHub and pick the one you want." },
  taken: { text: "That GitHub account is connected to another Moult workspace. Disconnect it there first." },
  failed: { text: "GitHub did not confirm the connection. Try again." },
};

export default async function GithubPage({ params, searchParams }: PageProps<"/app/[workspace]/developers/github">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/github");
  const [{ available, installations, followed }, products, { notice }] = await Promise.all([getGithubSettings(user.id, access.id), listProducts(user.id, access.id), searchParams]);
  const included = plans[access.plan].features.github;
  const message = typeof notice === "string" && Object.hasOwn(NOTICES, notice) ? NOTICES[notice] : null;
  const base = `/app/${access.slug}/developers/github`;
  // Plain links, not <Link>: these leave for github.com and must never be prefetched.
  const connect = (
    <a href={`${base}/connect`} className={buttonClasses({ variant: installations.length ? "secondary" : "primary" })}>
      {installations.length ? "Connect another account" : "Connect GitHub"}
    </a>
  );
  return (
    <>
      <PageHeader title="GitHub" docs={{ href: "/docs/github", label: "How it works" }} action={available && included && installations.length ? connect : undefined}>
        Turn releases and merged pull requests into drafts. Nothing is published until you publish it.
      </PageHeader>
      {included ? null : <PlanNotice>{installations.length ? "GitHub is part of the Pro plan. New releases and pull requests don’t create drafts right now." : "GitHub is part of the Pro plan."}</PlanNotice>}
      {message ? (
        <p role="status" className={cn("rounded-md px-3 py-2 text-sm", message.good ? "bg-success-subtle text-success-subtle-fg" : "bg-warning-subtle text-warning-subtle-fg")}>
          {message.text}
        </p>
      ) : null}
      {installations.length ? (
        <GithubManager
          workspaceSlug={access.slug}
          refreshHref={available ? `${base}/refresh` : null}
          installations={installations.map(({ id, installationId, accountLogin, repositories, suspendedAt }) => ({ id, installationId, accountLogin, repositories, suspended: suspendedAt !== null }))}
          followed={followed}
          products={products.filter((product) => !product.archivedAt).map(({ id, name }) => ({ id, name }))}
        />
      ) : (
        <Card>
          {available ? (
            <EmptyState
              icon={<GitPullRequest aria-hidden />}
              title="No GitHub account connected"
              description="Install the app on your account or organization, then pick repositories and the product each one belongs to."
              action={included ? (
                <div className="flex flex-col items-center gap-2">
                  {connect}
                  <a href={`${base}/refresh`} className="text-sm text-accent-text hover:underline">
                    I already installed it
                  </a>
                </div>
              ) : undefined}
            />
          ) : (
            <EmptyState icon={<GitPullRequest aria-hidden />} title="GitHub is not set up here" description="This installation of Moult has no GitHub App. Whoever runs it can add one with the GITHUB_APP settings." />
          )}
        </Card>
      )}
    </>
  );
}
