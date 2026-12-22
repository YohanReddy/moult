import "server-only";
import { z } from "zod";
import { clientAddress, peekRateLimit, rateLimit } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { receiveGithubEvent } from "@/server/services/github";
import { githubApp } from "./client";
import { verifyGithubSignature } from "./signature";

/** GitHub sends up to 25 MB, but releases and pull requests stay far below this. */
const MAX_BYTES = 4 * 1024 * 1024;

const reply = (status: number, message: string, headers?: HeadersInit) => Response.json({ message }, { status, headers });

/** The webhook address of the GitHub App. Nothing in the request is trusted before its signature checks out. */
export async function handleGithubWebhook(request: Request) {
  const app = githubApp();
  if (!app) return reply(404, "GitHub is not set up here.");
  const address = clientAddress(request.headers);
  const allowed = await peekRateLimit("github_webhook_failure", address);
  if (!allowed.ok) return reply(429, "Too many failed requests.", { "retry-after": String(Math.max(1, Math.ceil((allowed.resetAt - Date.now()) / 1000))) });

  const body = await readBody(request, MAX_BYTES);
  if (!body) return reply(413, "Payload too large.");
  if (!verifyGithubSignature(app.webhookSecret, body, request.headers.get("x-hub-signature-256"))) {
    await rateLimit("github_webhook_failure", address);
    return reply(401, "The signature does not match.");
  }
  const deliveryId = request.headers.get("x-github-delivery");
  const event = request.headers.get("x-github-event");
  if (!deliveryId || deliveryId.length > 100 || !event) return reply(400, "Missing GitHub headers.");
  let payload: unknown;
  try {
    payload = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(400, "Send JSON. Set the webhook's content type to application/json.");
  }
  try {
    return reply(200, await receiveGithubEvent(deliveryId, event, payload));
  } catch (error) {
    if (error instanceof z.ZodError) return reply(422, `Unexpected ${event} payload.`);
    console.error(`[github] could not handle ${event} ${deliveryId}`, error);
    return reply(500, "Could not handle this event. Redeliver it later.");
  }
}
