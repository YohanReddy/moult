import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { keyedHash } from "@/server/secrets";

/**
 * Signed links in emails. They carry ids, never an address, and each purpose has its own kind, so
 * a preferences link cannot confirm a subscription. Confirmation links expire. Unsubscribe and
 * preferences links do not: an old email's unsubscribe link has to keep working.
 */

export const CONFIRM_TTL_MS = 7 * 24 * 60 * 60_000;

const schema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("confirm"), w: z.uuid(), s: z.uuid(), t: z.number().int(), from: z.enum(["page", "widget"]) }),
  z.strictObject({ k: z.literal("manage"), w: z.uuid(), s: z.uuid() }),
  // Links in test emails, which belong to no subscriber.
  z.strictObject({ k: z.literal("test"), w: z.uuid() }),
]);
type Token = z.output<typeof schema>;

export function signEmailToken(token: Token) {
  const payload = Buffer.from(JSON.stringify(token)).toString("base64url");
  return `${payload}.${keyedHash("email-link", payload)}`;
}

/** The token's content, or why it is refused. `workspaceId` is the site the link was opened on. */
export function readEmailToken(raw: string | null | undefined, workspaceId: string, now = new Date()): Token | "invalid" | "expired" {
  const [payload, signature, ...rest] = (raw ?? "").slice(0, 1000).split(".");
  if (!payload || !signature || rest.length) return "invalid";
  const expected = Buffer.from(keyedHash("email-link", payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";
  const parsed = schema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
  if (!parsed.success || parsed.data.w !== workspaceId) return "invalid";
  if (parsed.data.k === "confirm" && now.getTime() > parsed.data.t + CONFIRM_TTL_MS) return "expired";
  return parsed.data;
}
