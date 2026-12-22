import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { recordDeliveryEvent, type DeliveryEvent } from "@/server/db/queries/email-sends";
import { clientAddress, peekRateLimit, rateLimit } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { signPayload } from "@/server/webhooks/signature";

/*
 * Resend's delivery events (https://resend.com/docs/dashboard/webhooks/event-types). Resend signs
 * with Svix, the scheme Standard Webhooks was made from: HMAC-SHA256 over id.timestamp.body.
 */

const MAX_BYTES = 256 * 1024;
const TOLERANCE_S = 5 * 60;

const eventSchema = z.object({
  type: z.string(),
  created_at: z.coerce.date(),
  data: z.object({
    // The tags the email was sent with. Mail that is not about a subscriber has none of ours.
    tags: z.object({ workspace: z.uuid(), recipient: z.uuid().optional(), subscriber: z.uuid().optional() }).optional().catch(undefined),
    bounce: z.object({ type: z.string().optional(), message: z.string().optional() }).optional(),
    failed: z.object({ reason: z.string().optional() }).optional(),
    suppressed: z.object({ message: z.string().optional() }).optional(),
  }),
});
type Payload = z.output<typeof eventSchema>;

function classify({ type, data }: Payload): { event: DeliveryEvent; detail?: string } | null {
  switch (type) {
    case "email.delivered":
      return { event: "delivered" };
    case "email.bounced":
      // A full mailbox or a busy server is not a reason to stop writing to someone.
      return data.bounce?.type === "Permanent" ? { event: "bounced", detail: data.bounce.message } : { event: "failed", detail: data.bounce?.message ?? "The mailbox could not take the email." };
    case "email.suppressed":
      // Resend holds the address back because it bounced or complained before.
      return { event: "bounced", detail: data.suppressed?.message };
    case "email.complained":
      return { event: "complained" };
    case "email.failed":
      return { event: "failed", detail: data.failed?.reason };
    case "email.opened":
      return { event: "opened" };
    case "email.clicked":
      return { event: "clicked" };
    default:
      return null;
  }
}

function verify(secret: string, headers: Headers, body: string, now: number) {
  const id = headers.get("svix-id");
  const timestamp = Number(headers.get("svix-timestamp"));
  if (!id || !Number.isInteger(timestamp) || Math.abs(now / 1000 - timestamp) > TOLERANCE_S) return false;
  const expected = Buffer.from(signPayload(secret, id, timestamp, body));
  return (headers.get("svix-signature") ?? "").split(" ").some((candidate) => {
    const given = Buffer.from(candidate);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const reply = (status: number, message: string) => Response.json({ message }, { status });

/** Every event is applied in a way that repeating or reordering cannot change, so ids need no log. */
export async function handleResendWebhook(request: Request) {
  if (!env.RESEND_WEBHOOK_SECRET) return reply(404, "Not set up here.");
  const address = clientAddress(request.headers);
  if (!(await peekRateLimit("resend_webhook_failure", address)).ok) return reply(429, "Too many failed requests.");
  const body = (await readBody(request, MAX_BYTES))?.toString("utf8");
  if (body === undefined) return reply(413, "Payload too large.");
  if (!verify(env.RESEND_WEBHOOK_SECRET, request.headers, body, Date.now())) {
    await rateLimit("resend_webhook_failure", address);
    return reply(401, "The signature does not match.");
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return reply(400, "Send JSON.");
  }
  const parsed = eventSchema.safeParse(json);
  if (!parsed.success) return reply(422, "Unexpected payload.");
  const outcome = classify(parsed.data);
  const { tags } = parsed.data.data;
  if (!outcome || !tags) return reply(200, "Nothing to do.");
  await recordDeliveryEvent({ workspaceId: tags.workspace }, { recipientId: tags.recipient, subscriberId: tags.subscriber }, outcome.event, parsed.data.created_at, outcome.detail);
  return reply(200, "Recorded.");
}
