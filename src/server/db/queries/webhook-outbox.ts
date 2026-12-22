import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { UpdateEvent, WebhookEvent } from "@/lib/webhook-events";
import { dispatch } from "@/server/jobs/dispatch";
import type { Transaction } from "../client";
import { subscribers, webhookDeliveries, webhookEndpoints } from "../schema";
import { afterCommit } from "../tenant";
import { onPro } from "./plan";
import { selectUpdateResources } from "./resources";

/** Autosave writes every few seconds; edits to one update are gathered for this long into one event. */
const COALESCE_MS = 60_000;

async function enqueue(tx: Transaction, workspaceId: string, event: WebhookEvent, data: () => Promise<unknown>, coalesceKey?: string) {
  const endpoints = await tx
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), eq(webhookEndpoints.enabled, true), sql`${event} = any(${webhookEndpoints.events})`, onPro(sql`${workspaceId}::uuid`)));
  if (!endpoints.length) return;
  const now = Date.now();
  const payload = { type: event, timestamp: new Date(now).toISOString(), data: await data() };
  const nextAttemptAt = new Date(now + (coalesceKey ? COALESCE_MS : 0));
  const rows = await tx
    .insert(webhookDeliveries)
    .values(endpoints.map((endpoint) => ({ workspaceId, endpointId: endpoint.id, event, payload, coalesceKey, nextAttemptAt })))
    .onConflictDoUpdate({
      target: [webhookDeliveries.endpointId, webhookDeliveries.coalesceKey],
      targetWhere: sql`"webhook_deliveries"."status" = 'pending' and "webhook_deliveries"."attempts" = 0`,
      set: { payload },
    })
    .returning({ id: webhookDeliveries.id, inserted: sql<boolean>`xmax = 0` });
  const created = rows.filter((row) => row.inserted);
  afterCommit(tx, async () => {
    for (const row of created) await dispatch({ name: "webhook/created", data: { workspaceId, deliveryId: row.id } });
  });
}

/**
 * Records an update event for every endpoint subscribed to it. Called inside the transaction that
 * makes the change, so the event exists exactly when the change does.
 */
export function enqueueUpdateEvent(tx: Transaction, workspaceId: string, updateId: string, event: UpdateEvent) {
  const load = async () => ({ update: (await selectUpdateResources(tx, workspaceId, [updateId]))[0] });
  return enqueue(tx, workspaceId, event, load, event === "update.updated" ? `update:${updateId}` : undefined);
}

/** Records that someone confirmed their subscription, in the transaction that activates it. */
export function enqueueSubscriberCreated(tx: Transaction, workspaceId: string, subscriberId: string) {
  return enqueue(tx, workspaceId, "subscriber.created", async () => {
    const [subscriber] = await tx
      .select({ id: subscribers.id, email: subscribers.email, status: subscribers.status, confirmedAt: subscribers.confirmedAt, createdAt: subscribers.createdAt })
      .from(subscribers)
      .where(and(eq(subscribers.workspaceId, workspaceId), eq(subscribers.id, subscriberId)));
    return { subscriber };
  });
}
