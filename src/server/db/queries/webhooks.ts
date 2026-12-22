import "server-only";
import { and, asc, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import type { Actor } from "@/server/actor";
import { webhookDeliveries, webhookEndpoints } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };
type EndpointRow = typeof webhookEndpoints.$inferSelect;

const own = (ctx: Ctx, id: string) => and(eq(webhookEndpoints.workspaceId, ctx.workspaceId), eq(webhookEndpoints.id, id));
const ownDelivery = (ctx: Ctx, id: string) => and(eq(webhookDeliveries.workspaceId, ctx.workspaceId), eq(webhookDeliveries.id, id));

const visible = {
  id: webhookEndpoints.id,
  url: webhookEndpoints.url,
  description: webhookEndpoints.description,
  events: webhookEndpoints.events,
  enabled: webhookEndpoints.enabled,
  disabledReason: webhookEndpoints.disabledReason,
  failingSince: webhookEndpoints.failingSince,
  previousSecretExpiresAt: webhookEndpoints.previousSecretExpiresAt,
  createdAt: webhookEndpoints.createdAt,
  updatedAt: webhookEndpoints.updatedAt,
};

export async function selectEndpoints(ctx: Ctx) {
  return withWorkspace(ctx, (tx) => tx.select(visible).from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, ctx.workspaceId)).orderBy(asc(webhookEndpoints.createdAt), asc(webhookEndpoints.id)));
}

export async function selectEndpoint(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => (await tx.select(visible).from(webhookEndpoints).where(own(ctx, id)))[0] ?? null);
}

export type EndpointValues = { url: string; description: string; events: string[]; enabled: boolean };

export async function insertEndpoint(ctx: Ctx, actorId: Actor, values: EndpointValues & { secret: string }, max: number) {
  return withWorkspace(ctx, async (tx) => {
    // Serializes creation per workspace, so two requests at once cannot both pass the limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`webhooks:${ctx.workspaceId}`}))`);
    const existing = await tx.select({ id: webhookEndpoints.id }).from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, ctx.workspaceId));
    if (existing.length >= max) return null;
    const [row] = await tx.insert(webhookEndpoints).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: webhookEndpoints.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "webhook.created", targetType: "webhook", targetId: row.id, metadata: { name: values.url } });
    return row;
  });
}

export async function updateEndpointRow(ctx: Ctx, actorId: Actor, id: string, values: Partial<EndpointValues>) {
  return withWorkspace(ctx, async (tx) => {
    // Turning an endpoint on again is a fresh start: the old run of failures no longer counts.
    const reset: Partial<EndpointRow> = values.enabled ? { failingSince: null, disabledReason: null } : {};
    const [row] = await tx.update(webhookEndpoints).set({ ...values, ...reset }).where(own(ctx, id)).returning({ url: webhookEndpoints.url });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "webhook.updated", targetType: "webhook", targetId: id, metadata: { name: row.url } });
    return row ?? null;
  });
}

export async function deleteEndpointRow(ctx: Ctx, actorId: Actor, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.delete(webhookEndpoints).where(own(ctx, id)).returning({ url: webhookEndpoints.url });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "webhook.deleted", targetType: "webhook", targetId: id, metadata: { name: row.url } });
    return row ?? null;
  });
}

export async function rotateEndpointSecret(ctx: Ctx, actorId: Actor, id: string, secret: string, previousUntil: Date) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(webhookEndpoints)
      .set({ secret, previousSecret: sql`${webhookEndpoints.secret}`, previousSecretExpiresAt: previousUntil })
      .where(own(ctx, id))
      .returning({ url: webhookEndpoints.url });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "webhook.secret_rotated", targetType: "webhook", targetId: id, metadata: { name: row.url } });
    return row ?? null;
  });
}

/* ------------------------------------------------------------------ Deliveries */

export async function selectDeliveries(ctx: Ctx, endpointId: string, options: { limit: number; cursor?: { value: string; id: string } }) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: webhookDeliveries.id,
        event: webhookDeliveries.event,
        status: webhookDeliveries.status,
        attempts: webhookDeliveries.attempts,
        nextAttemptAt: webhookDeliveries.nextAttemptAt,
        lastAttemptAt: webhookDeliveries.lastAttemptAt,
        responseStatus: webhookDeliveries.responseStatus,
        responseBody: webhookDeliveries.responseBody,
        durationMs: webhookDeliveries.durationMs,
        error: webhookDeliveries.error,
        // Enough to see what was sent. A whole update can be 200 KB, times a page of these.
        payload: sql<string>`left(jsonb_pretty(${webhookDeliveries.payload}), 4000)`,
        createdAt: webhookDeliveries.createdAt,
        value: sql<string>`(${webhookDeliveries.createdAt})::text`,
      })
      .from(webhookDeliveries)
      .where(
        and(
          eq(webhookDeliveries.workspaceId, ctx.workspaceId),
          eq(webhookDeliveries.endpointId, endpointId),
          options.cursor ? sql`(${webhookDeliveries.createdAt}, ${webhookDeliveries.id}) < (${options.cursor.value}::timestamptz, ${options.cursor.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
      .limit(options.limit + 1);
    const items = rows.slice(0, options.limit);
    const last = items.at(-1);
    return { items: items.map(({ value, ...item }) => item), nextCursor: rows.length > options.limit && last ? { value: last.value, id: last.id } : null };
  });
}

export async function insertDelivery(ctx: Ctx, endpointId: string, event: string, payload: unknown, now: Date) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(webhookDeliveries).values({ workspaceId: ctx.workspaceId, endpointId, event, payload, nextAttemptAt: now }).returning({ id: webhookDeliveries.id });
    return row;
  });
}

/** Queues a finished delivery again under the same id, so receivers that already handled it can tell. */
export async function requeueDelivery(ctx: Ctx, id: string, now: Date) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(webhookDeliveries)
      .set({ status: "pending", attempts: 0, nextAttemptAt: now, coalesceKey: null })
      .where(and(ownDelivery(ctx, id), inArray(webhookDeliveries.status, ["delivered", "failed"])))
      .returning({ id: webhookDeliveries.id });
    return row ?? null;
  });
}

/**
 * Takes a due delivery for one attempt. The claim counts the attempt and pushes the next one past
 * the lease, so two runners never send the same attempt, and a runner that dies is retried.
 */
export async function claimDelivery(ctx: Ctx, id: string, now: Date, leaseMs: number) {
  return withWorkspace(ctx, async (tx) => {
    const [delivery] = await tx
      .update(webhookDeliveries)
      .set({ attempts: sql`${webhookDeliveries.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + leaseMs), lastAttemptAt: now })
      .where(and(ownDelivery(ctx, id), eq(webhookDeliveries.status, "pending"), lte(webhookDeliveries.nextAttemptAt, now)))
      .returning();
    if (!delivery) return null;
    const [endpoint] = await tx.select().from(webhookEndpoints).where(own(ctx, delivery.endpointId));
    return { delivery, endpoint };
  });
}

export async function selectDeliveryState(ctx: Ctx, id: string) {
  return withWorkspace(
    ctx,
    async (tx) => (await tx.select({ status: webhookDeliveries.status, nextAttemptAt: webhookDeliveries.nextAttemptAt }).from(webhookDeliveries).where(ownDelivery(ctx, id)))[0] ?? null,
  );
}

export type AttemptOutcome = {
  status: "delivered" | "pending" | "failed";
  nextAttemptAt: Date | null;
  responseStatus: number | null;
  responseBody: string | null;
  durationMs: number | null;
  error: string | null;
};

/**
 * Records an attempt and keeps the endpoint's failure run up to date. `disable` decides, from when
 * the run started, whether the endpoint is turned off; the return value says whether this call did it.
 */
export async function recordAttempt(ctx: Ctx, deliveryId: string, endpointId: string, outcome: AttemptOutcome, now: Date, disable: (failingSince: Date) => string | null) {
  return withWorkspace(ctx, async (tx) => {
    await tx.update(webhookDeliveries).set(outcome).where(ownDelivery(ctx, deliveryId));
    if (outcome.status === "delivered") {
      await tx.update(webhookEndpoints).set({ failingSince: null }).where(own(ctx, endpointId));
      return null;
    }
    const [endpoint] = await tx.select({ url: webhookEndpoints.url, enabled: webhookEndpoints.enabled, failingSince: webhookEndpoints.failingSince }).from(webhookEndpoints).where(own(ctx, endpointId)).for("update");
    if (!endpoint?.enabled) return null;
    const failingSince = endpoint.failingSince ?? now;
    const reason = disable(failingSince);
    await tx
      .update(webhookEndpoints)
      .set({ failingSince, ...(reason ? { enabled: false, disabledReason: reason } : {}) })
      .where(own(ctx, endpointId));
    if (!reason) return null;
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: null, action: "webhook.disabled", targetType: "webhook", targetId: endpointId, metadata: { name: endpoint.url, reason } });
    return { url: endpoint.url, reason };
  });
}

export async function selectDueDeliveries(ctx: Ctx, now: Date, limit: number) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: webhookDeliveries.id })
      .from(webhookDeliveries)
      .where(and(eq(webhookDeliveries.workspaceId, ctx.workspaceId), eq(webhookDeliveries.status, "pending"), lte(webhookDeliveries.nextAttemptAt, now)))
      .orderBy(asc(webhookDeliveries.nextAttemptAt))
      .limit(limit),
  );
}

export async function purgeDeliveries(ctx: Ctx, before: Date) {
  await withWorkspace(ctx, (tx) => tx.delete(webhookDeliveries).where(and(eq(webhookDeliveries.workspaceId, ctx.workspaceId), lt(webhookDeliveries.createdAt, before))));
}
