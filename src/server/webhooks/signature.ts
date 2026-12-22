import { createHmac, randomBytes } from "node:crypto";

/** Standard Webhooks signatures (https://www.standardwebhooks.com): HMAC-SHA256 over id.timestamp.body. */

const PREFIX = "whsec_";

export const newSigningSecret = () => `${PREFIX}${randomBytes(32).toString("base64")}`;

export function signPayload(secret: string, id: string, timestamp: number, body: string) {
  const key = Buffer.from(secret.slice(PREFIX.length), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

/** Several secrets sign during a rotation; receivers accept the message when any signature matches. */
export function webhookHeaders(secrets: string[], id: string, body: string, now: Date) {
  const timestamp = Math.floor(now.getTime() / 1000);
  return {
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": secrets.map((secret) => signPayload(secret, id, timestamp, body)).join(" "),
  };
}
