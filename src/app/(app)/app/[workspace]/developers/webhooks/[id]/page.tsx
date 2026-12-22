import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { WebhookEvent } from "@/lib/webhook-events";
import { getEndpoint, listDeliveries } from "@/server/services/webhooks";
import { requireDeveloper } from "../../access";
import { EndpointDetail } from "./endpoint-detail";

export const metadata: Metadata = { title: "Webhook" };

export default async function WebhookPage({ params, searchParams }: PageProps<"/app/[workspace]/developers/webhooks/[id]">) {
  const { workspace, id } = await params;
  const { user, access } = await requireDeveloper(workspace, `/webhooks/${id}`);
  const endpoint = await getEndpoint(user.id, access.id, id);
  if (!endpoint) notFound();
  const { cursor } = await searchParams;
  const deliveries = await listDeliveries(user.id, access.id, id, typeof cursor === "string" ? cursor : undefined);
  return (
    <EndpointDetail
      workspaceSlug={access.slug}
      timezone={access.timezone}
      endpoint={{
        id: endpoint.id,
        url: endpoint.url,
        description: endpoint.description,
        events: endpoint.events as WebhookEvent[],
        enabled: endpoint.enabled,
        disabledReason: endpoint.disabledReason,
        failingSince: endpoint.failingSince?.toISOString() ?? null,
      }}
      firstPage={cursor === undefined}
      nextCursor={deliveries.nextCursor}
      deliveries={deliveries.items.map((delivery) => ({
        id: delivery.id,
        event: delivery.event,
        status: delivery.status,
        attempts: delivery.attempts,
        responseStatus: delivery.responseStatus,
        responseBody: delivery.responseBody,
        durationMs: delivery.durationMs,
        error: delivery.error,
        payload: delivery.payload,
        createdAt: delivery.createdAt.toISOString(),
        nextAttemptAt: delivery.nextAttemptAt?.toISOString() ?? null,
      }))}
    />
  );
}
