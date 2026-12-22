import "server-only";
import DodoPayments from "dodopayments";
import { z } from "zod";
import { env } from "@/lib/env";
import { clientAddress, peekRateLimit, rateLimit } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { receiveBillingEvent } from "@/server/services/billing";

const MAX_BYTES = 256 * 1024;
const reply = (status: number, message: string) => Response.json({ message }, { status });

/** Only what every event has. The subscription in `data` is checked where it is used. */
const eventSchema = z.object({ type: z.string().max(100), timestamp: z.coerce.date(), data: z.unknown() });

/** Checks the signature over the exact bytes received, and its age. */
function verify(webhookKey: string, headers: Headers, body: string): unknown {
  const names = ["webhook-id", "webhook-timestamp", "webhook-signature"];
  // Verifying needs no API access, so the client gets no key that could be used by mistake.
  const client = new DodoPayments({ bearerToken: "unused-only-verifies-webhooks", webhookKey, baseURL: null, environment: "test_mode" });
  try {
    return client.webhooks.unwrap(body, { headers: Object.fromEntries(names.map((name) => [name, headers.get(name) ?? ""])) });
  } catch {
    return null;
  }
}

/**
 * Dodo's webhook: the only way a subscription changes. A problem on our side answers with an
 * error, so Dodo sends the event again (it keeps trying for about a day).
 */
export async function handleDodoWebhook(request: Request, invalidateSite: (workspaceId: string) => void) {
  if (!env.DODO_PAYMENTS_WEBHOOK_KEY) return reply(404, "Not set up here.");
  const address = clientAddress(request.headers);
  if (!(await peekRateLimit("dodo_webhook_failure", address)).ok) return reply(429, "Too many failed requests.");
  const body = (await readBody(request, MAX_BYTES))?.toString("utf8");
  if (body === undefined) return reply(413, "Payload too large.");
  const payload = verify(env.DODO_PAYMENTS_WEBHOOK_KEY, request.headers, body);
  if (!payload) {
    await rateLimit("dodo_webhook_failure", address);
    return reply(401, "The signature does not match.");
  }
  const parsed = eventSchema.safeParse(payload);
  if (!parsed.success) return reply(422, "Unexpected payload.");
  const { type, timestamp, data } = parsed.data;
  const workspaceId = await receiveBillingEvent(request.headers.get("webhook-id")!, { type, timestamp, data });
  if (workspaceId) invalidateSite(workspaceId);
  return reply(200, "Received.");
}
