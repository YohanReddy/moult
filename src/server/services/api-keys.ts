import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { SCOPES, type Scope } from "@/lib/scopes";
import type { ApiKeyActor } from "@/server/actor";
import { assertWithinPlan } from "@/server/billing/entitlements";
import { findApiKeyByHash, insertApiKey, revokeApiKeyRow, selectApiKeys, touchApiKey } from "@/server/db/queries/api-keys";
import { AppError } from "@/server/errors";
import { authorizeAction, hashToken } from "./workspaces";

const PREFIX = "moult_live_";
const KEY = /^moult_live_[A-Za-z0-9_-]{43}$/;

const EXPIRY_DAYS = ["30", "90", "365"] as const;

const createSchema = z.object({
  name: z.string().trim().min(1, "Name the key.").max(80, "Keep the name under 80 characters."),
  scopes: z.array(z.enum(SCOPES)).min(1, "Pick at least one scope."),
  /** Days until the key stops working, or "never". */
  expires: z.enum([...EXPIRY_DAYS, "never"]),
});

export type ApiKeyInput = z.input<typeof createSchema>;

/** Creates a key and returns it in full. This is the only time it exists outside the caller's hands. */
export async function createApiKey(userId: string, workspaceId: string, input: ApiKeyInput, now = new Date()) {
  await authorizeAction(userId, workspaceId, "api_keys.manage");
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message, String(parsed.error.issues[0].path[0]));
  await assertWithinPlan("api", workspaceId);
  const { name, scopes, expires } = parsed.data;
  const key = `${PREFIX}${randomBytes(32).toString("base64url")}`;
  const row = await insertApiKey({ workspaceId }, userId, {
    name,
    scopes: [...new Set(scopes)],
    prefix: key.slice(0, PREFIX.length + 4),
    keyHash: hashToken(key),
    expiresAt: expires === "never" ? null : new Date(now.getTime() + Number(expires) * 24 * 60 * 60 * 1000),
  });
  return { id: row.id, key };
}

export async function listApiKeys(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "api_keys.manage");
  return selectApiKeys({ workspaceId });
}

export async function revokeApiKey(userId: string, workspaceId: string, keyId: string) {
  await authorizeAction(userId, workspaceId, "api_keys.manage");
  const row = z.uuid().safeParse(keyId).success ? await revokeApiKeyRow({ workspaceId }, userId, keyId) : null;
  if (!row) throw new AppError("not_found", "This key does not exist or is already revoked.");
}

/** The actor behind an Authorization header, or null. Revoked and expired keys stop working at once. */
export async function authenticateApiKey(authorization: string | null, now = new Date()): Promise<ApiKeyActor | null> {
  const key = /^Bearer (\S+)$/i.exec(authorization ?? "")?.[1];
  if (!key || !KEY.test(key)) return null;
  const row = await findApiKeyByHash(hashToken(key));
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now)) return null;
  await touchApiKey(row.id, now);
  return { apiKeyId: row.id, workspaceId: row.workspaceId, scopes: row.scopes as Scope[] };
}
