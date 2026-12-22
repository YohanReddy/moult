import "server-only";
import { purgeGithubEvents } from "@/server/db/queries/github";
import { z } from "zod";
import { TEST_EVENT, WEBHOOK_EVENTS } from "@/lib/webhook-events";
import type { Actor } from "@/server/actor";
import { assertWithinPlan } from "@/server/billing/entitlements";
import { selectDomainContacts } from "@/server/db/queries/domains";
import {
  claimDelivery,
  deleteEndpointRow,
  insertDelivery,
  insertEndpoint,
  purgeDeliveries,
  recordAttempt,
  requeueDelivery,
  rotateEndpointSecret,
  selectDeliveries,
  selectDeliveryState,
  selectDueDeliveries,
  selectEndpoint,
  selectEndpoints,
  updateEndpointRow,
  type AttemptOutcome,
} from "@/server/db/queries/webhooks";
import { selectAllWorkspaceIds } from "@/server/db/queries/workspaces";
import { purgeIdempotencyKeys } from "@/server/db/queries/api-keys";
import { sendEmail } from "@/server/email";
import { AppError } from "@/server/errors";
import { dispatch } from "@/server/jobs/dispatch";
import { decodeCursor, encodeCursor } from "@/server/cursor";
import { rateLimit } from "@/server/ratelimit";
import { decryptSecret, encryptSecret } from "@/server/secrets";
import { safePost, webhookUrlProblem, type SafeResponse } from "@/server/webhooks/safe-request";
import { newSigningSecret, webhookHeaders } from "@/server/webhooks/signature";
import { env } from "@/lib/env";
import { authorizeAction } from "./workspaces";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Waits before attempts 2 to 8. With the first attempt at once, the last one is about a day later. */
export const RETRY_DELAYS_MS = [5 * SECOND, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 5 * HOUR, 8 * HOUR, 8 * HOUR] as const;
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
/** An endpoint that has failed for this long, with a delivery out of attempts, is turned off. */
const DISABLE_AFTER_MS = 20 * HOUR;
const ROTATION_OVERLAP_MS = 24 * HOUR;
const DELIVERY_RETENTION_MS = 30 * 24 * HOUR;
const TIMEOUT_MS = 10 * SECOND;
const LEASE_MS = MINUTE;
const RESPONSE_KEPT_BYTES = 2048;
export const MAX_ENDPOINTS = 10;

const isUuid = (value: string) => z.uuid().safeParse(value).success;

/* ------------------------------------------------------------------ Endpoints */

const endpointSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2000, "This URL is too long.")
    .superRefine((value, ctx) => {
      const problem = webhookUrlProblem(value);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  description: z.string().trim().max(200, "Keep the description under 200 characters.").default(""),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Pick at least one event.").transform((events) => [...new Set(events)]),
  enabled: z.boolean().default(true),
});

export type EndpointInput = z.input<typeof endpointSchema>;

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message, String(parsed.error.issues[0].path[0] ?? ""));
  return parsed.data;
}

export async function listEndpoints(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  return selectEndpoints({ workspaceId });
}

export async function getEndpoint(actor: Actor, workspaceId: string, id: string) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  return isUuid(id) ? selectEndpoint({ workspaceId }, id) : null;
}

/** Returns the signing secret, which is shown this once. */
export async function createEndpoint(actor: Actor, workspaceId: string, input: EndpointInput) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  await assertWithinPlan("webhooks", workspaceId);
  const values = parse(endpointSchema, input);
  const secret = newSigningSecret();
  const row = await insertEndpoint({ workspaceId }, actor, { ...values, secret: encryptSecret(secret) }, MAX_ENDPOINTS);
  if (!row) throw new AppError("conflict", `A workspace can have at most ${MAX_ENDPOINTS} webhook endpoints.`);
  return { id: row.id, secret };
}

export async function updateEndpoint(actor: Actor, workspaceId: string, id: string, input: Partial<EndpointInput>) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  await assertWithinPlan("webhooks", workspaceId);
  // Defaults must not sneak into a partial change, so only the keys that were sent are applied.
  const values = parse(endpointSchema.partial(), input);
  const sent = Object.fromEntries(Object.entries(values).filter(([key]) => input[key as keyof EndpointInput] !== undefined));
  if (!isUuid(id) || !(await updateEndpointRow({ workspaceId }, actor, id, sent))) throw new AppError("not_found", "Webhook endpoint not found.");
}

export async function deleteEndpoint(actor: Actor, workspaceId: string, id: string) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  if (!isUuid(id) || !(await deleteEndpointRow({ workspaceId }, actor, id))) throw new AppError("not_found", "Webhook endpoint not found.");
}

/** Issues a new secret. The old one keeps signing alongside it for a day, so nothing is missed. */
export async function rotateSecret(actor: Actor, workspaceId: string, id: string, now = new Date()) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  await assertWithinPlan("webhooks", workspaceId);
  const secret = newSigningSecret();
  const row = isUuid(id) ? await rotateEndpointSecret({ workspaceId }, actor, id, encryptSecret(secret), new Date(now.getTime() + ROTATION_OVERLAP_MS)) : null;
  if (!row) throw new AppError("not_found", "Webhook endpoint not found.");
  return { secret };
}

/* ------------------------------------------------------------------ Delivery log */

export async function listDeliveries(actor: Actor, workspaceId: string, endpointId: string, cursor?: string) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  const page = await selectDeliveries({ workspaceId }, endpointId, { limit: 25, cursor: decodeCursor(cursor) });
  return { items: page.items, nextCursor: encodeCursor(page.nextCursor) };
}

async function limitSends(workspaceId: string) {
  const limit = await rateLimit("webhook_send", workspaceId);
  if (!limit.ok) throw new AppError("conflict", "Too many test events and redeliveries. Wait a minute and try again.");
}

/** Sends a test event right away and reports how it went. Test events are not retried. */
export async function sendTestEvent(actor: Actor, workspaceId: string, endpointId: string, now = new Date()) {
  const endpoint = await getEndpoint(actor, workspaceId, endpointId);
  if (!endpoint) throw new AppError("not_found", "Webhook endpoint not found.");
  if (!endpoint.enabled) throw new AppError("invalid", "Turn the endpoint on before sending a test event.");
  await assertWithinPlan("webhooks", workspaceId);
  await limitSends(workspaceId);
  const payload = { type: TEST_EVENT, timestamp: now.toISOString(), data: { message: "This is a test event from Moult." } };
  const { id } = await insertDelivery({ workspaceId }, endpoint.id, TEST_EVENT, payload, now);
  return attemptDelivery(workspaceId, id, now);
}

/** Sends a finished delivery again, with the same id and payload. Retries follow the usual schedule. */
export async function redeliver(actor: Actor, workspaceId: string, deliveryId: string, now = new Date()) {
  await authorizeAction(actor, workspaceId, "webhooks.manage");
  await assertWithinPlan("webhooks", workspaceId);
  await limitSends(workspaceId);
  if (!isUuid(deliveryId) || !(await requeueDelivery({ workspaceId }, deliveryId, now))) throw new AppError("not_found", "This delivery does not exist or is still being sent.");
  const outcome = await attemptDelivery(workspaceId, deliveryId, now);
  if (outcome?.status === "pending") await dispatch({ name: "webhook/created", data: { workspaceId, deliveryId } });
  return outcome;
}

/* ------------------------------------------------------------------ Sending */

/**
 * Makes one attempt if the delivery is due, and records it. Safe to call at any time from any
 * number of runners: only one claims the attempt. Returns null when there was nothing to do.
 */
export async function attemptDelivery(workspaceId: string, deliveryId: string, now = new Date(), send: typeof safePost = safePost): Promise<AttemptOutcome | null> {
  const ctx = { workspaceId };
  const claimed = await claimDelivery(ctx, deliveryId, now, LEASE_MS);
  if (!claimed) return null;
  const { delivery, endpoint } = claimed;
  const final = (error: string): AttemptOutcome => ({ status: "failed", nextAttemptAt: null, responseStatus: null, responseBody: null, durationMs: null, error });
  if (!endpoint.enabled) {
    const outcome = final("The endpoint is turned off.");
    await recordAttempt(ctx, delivery.id, endpoint.id, outcome, now, () => null);
    return outcome;
  }

  const body = JSON.stringify(delivery.payload);
  const secrets = [endpoint.secret, ...(endpoint.previousSecret && endpoint.previousSecretExpiresAt && endpoint.previousSecretExpiresAt > now ? [endpoint.previousSecret] : [])].map(decryptSecret);
  const started = performance.now();
  let response: SafeResponse | null = null;
  let error: string | null = null;
  try {
    response = await send(endpoint.url, {
      headers: { "content-type": "application/json", "user-agent": "Moult-Webhooks/1.0", ...webhookHeaders(secrets, delivery.id, body, now) },
      body,
      timeoutMs: TIMEOUT_MS,
      maxResponseBytes: RESPONSE_KEPT_BYTES,
    });
  } catch (cause) {
    error = cause instanceof Error && cause.message ? cause.message.slice(0, 300) : "The request failed.";
  }
  const ok = response !== null && response.status >= 200 && response.status < 300;
  if (response && !ok) error = response.status >= 300 && response.status < 400 ? `Answered ${response.status}. Redirects are not followed.` : `Answered ${response.status}.`;

  const lastAttempt = delivery.event === TEST_EVENT || delivery.attempts >= MAX_ATTEMPTS;
  const gone = response?.status === 410;
  const status = ok ? "delivered" : lastAttempt || gone ? "failed" : "pending";
  const outcome: AttemptOutcome = {
    status,
    nextAttemptAt: status === "pending" ? new Date(now.getTime() + RETRY_DELAYS_MS[delivery.attempts - 1]) : null,
    responseStatus: response?.status ?? null,
    // Postgres text cannot hold NUL, and a receiver may answer with anything.
    responseBody: response?.body.replaceAll("\0", "") ?? null,
    durationMs: Math.round(performance.now() - started),
    error,
  };
  const disabled = await recordAttempt(ctx, delivery.id, endpoint.id, outcome, now, (failingSince) => {
    if (delivery.event === TEST_EVENT) return null;
    if (gone) return "It answered 410 Gone, which means it no longer wants events.";
    if (status === "failed" && now.getTime() - failingSince.getTime() >= DISABLE_AFTER_MS) return "Every delivery failed for about a day.";
    return null;
  });
  if (disabled) await notifyDisabled(workspaceId, endpoint.id, disabled);
  return outcome;
}

async function notifyDisabled(workspaceId: string, endpointId: string, { url, reason }: { url: string; reason: string }) {
  for (const contact of await selectDomainContacts(workspaceId)) {
    await sendEmail({
      to: contact.email,
      subject: `Webhook turned off in ${contact.workspaceName}`,
      text: [
        `Hi ${contact.name},`,
        `Moult stopped sending events to ${url}. ${reason}`,
        `Once the receiver works again, turn the endpoint back on and redeliver what it missed:`,
        `${env.APP_URL}/app/${contact.workspaceSlug}/developers/webhooks/${endpointId}`,
      ].join("\n\n"),
    });
  }
}

/** When the next attempt of a delivery is due, or null when it is finished. For the job runner. */
export async function nextAttempt(workspaceId: string, deliveryId: string) {
  const state = await selectDeliveryState({ workspaceId }, deliveryId);
  return state?.status === "pending" ? state.nextAttemptAt : null;
}

/** Catch-up sweep: sends everything that is due, whether or not its own job arrived. */
export async function sendDueDeliveries(now = new Date()) {
  let sent = 0;
  for (const workspaceId of await selectAllWorkspaceIds()) {
    const due = await selectDueDeliveries({ workspaceId }, now, 100);
    for (let i = 0; i < due.length; i += 10) {
      const outcomes = await Promise.all(due.slice(i, i + 10).map((row) => attemptDelivery(workspaceId, row.id, now)));
      sent += outcomes.filter(Boolean).length;
    }
  }
  return sent;
}

/** Drops delivery logs after 30 days and remembered API responses after one. */
export async function purgeDeveloperLogs(now: Date) {
  for (const workspaceId of await selectAllWorkspaceIds()) {
    await purgeDeliveries({ workspaceId }, new Date(now.getTime() - DELIVERY_RETENTION_MS));
    await purgeIdempotencyKeys({ workspaceId }, now);
  }
  await purgeGithubEvents(new Date(now.getTime() - DELIVERY_RETENTION_MS));
}
