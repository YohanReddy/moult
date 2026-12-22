import type { Metadata } from "next";
import { Webhook } from "lucide-react";
import Link from "next/link";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { Badge } from "@/components/ui/badge";
import { Card, EmptyState } from "@/components/ui/feedback";
import { plans } from "@/server/billing/plans";
import { listEndpoints, MAX_ENDPOINTS } from "@/server/services/webhooks";
import { requireDeveloper } from "../access";
import { PageHeader } from "../page-header";
import { CreateEndpoint } from "./create-endpoint";
import { endpointState } from "./endpoint-state";

export const metadata: Metadata = { title: "Webhooks" };

export default async function WebhooksPage({ params }: PageProps<"/app/[workspace]/developers/webhooks">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/webhooks");
  const endpoints = await listEndpoints(user.id, access.id);
  const included = plans[access.plan].features.webhooks;
  return (
    <>
      <PageHeader title="Webhooks" docs={{ href: "/docs/webhooks", label: "Read the webhook docs" }} action={
          // Always mounted, in this one place: it holds the new signing secret while the list below changes.
          included ? <CreateEndpoint workspaceSlug={access.slug} full={endpoints.length >= MAX_ENDPOINTS} /> : undefined
        }>
        Tell your own server when an update is created, scheduled or published.
      </PageHeader>
      {included ? null : <PlanNotice>{endpoints.length ? "Webhooks are part of the Pro plan. Yours are paused and keep their settings." : "Webhooks are part of the Pro plan."}</PlanNotice>}
      <Card>
        {endpoints.length ? (
          <ul className="flex flex-col divide-y">
            {endpoints.map((endpoint) => {
              const state = endpointState(endpoint);
              return (
                <li key={endpoint.id} className="relative flex flex-col gap-1 p-4 hover:bg-subtle">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold break-all">
                      <Link href={`/app/${access.slug}/developers/webhooks/${endpoint.id}`} className="after:absolute after:inset-0">
                        {endpoint.url}
                      </Link>
                    </h2>
                    <Badge tone={state.tone} dot>
                      {state.label}
                    </Badge>
                  </div>
                  {endpoint.description ? <p className="text-sm text-fg-muted">{endpoint.description}</p> : null}
                  <p className="font-mono text-xs break-words text-fg-subtle">{endpoint.events.join(", ")}</p>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={<Webhook aria-hidden />} title="No webhooks yet" description="Add your server's address and choose which events it should hear about." />
        )}
      </Card>
    </>
  );
}
