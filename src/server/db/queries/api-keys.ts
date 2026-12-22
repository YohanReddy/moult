import "server-only";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "../client";
import { apiKeys, idempotencyKeys, users } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };

const LAST_USED_PRECISION_MS = 60_000;

export async function selectApiKeys(ctx: Ctx) {
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      expiresAt: apiKeys.expiresAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
      createdByName: users.name,
    })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdById))
    .where(eq(apiKeys.workspaceId, ctx.workspaceId))
    .orderBy(desc(apiKeys.createdAt));
}

export type ApiKeyValues = { name: string; prefix: string; keyHash: string; scopes: string[]; expiresAt: Date | null };

export async function insertApiKey(ctx: Ctx, userId: string, values: ApiKeyValues) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(apiKeys).values({ workspaceId: ctx.workspaceId, createdById: userId, ...values }).returning({ id: apiKeys.id });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "api_key.created", targetType: "api_key", targetId: row.id, metadata: { name: values.name, scopes: values.scopes } });
    return row;
  });
}

export async function revokeApiKeyRow(ctx: Ctx, userId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.workspaceId, ctx.workspaceId), eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
      .returning({ name: apiKeys.name });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: userId, action: "api_key.revoked", targetType: "api_key", targetId: id, metadata: { name: row.name } });
    return row ?? null;
  });
}

/** The lookup every API request starts with. The workspace comes from the key, never from the request. */
export async function findApiKeyByHash(keyHash: string) {
  const [row] = await db
    .select({ id: apiKeys.id, workspaceId: apiKeys.workspaceId, scopes: apiKeys.scopes, expiresAt: apiKeys.expiresAt, revokedAt: apiKeys.revokedAt })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, keyHash))
    .limit(1);
  return row ?? null;
}

/** Notes that a key was used, at most once a minute so reads stay cheap. */
export async function touchApiKey(id: string, now: Date) {
  await db
    .update(apiKeys)
    .set({ lastUsedAt: now })
    .where(and(eq(apiKeys.id, id), or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, new Date(now.getTime() - LAST_USED_PRECISION_MS)))));
}

/* ------------------------------------------------------------------ Idempotency keys */

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
/** A request that has not finished after this long crashed; its key may be used again. */
const IN_PROGRESS_MS = 60_000;

type IdempotencyRef = Ctx & { apiKeyId: string; key: string };

const idempotencyWhere = (ref: IdempotencyRef) =>
  and(eq(idempotencyKeys.workspaceId, ref.workspaceId), eq(idempotencyKeys.apiKeyId, ref.apiKeyId), eq(idempotencyKeys.key, ref.key));

/** Claims a key for a new request, or returns what is already recorded under it. */
export async function claimIdempotencyKey(ref: IdempotencyRef, requestHash: string, now: Date) {
  return withWorkspace(ref, async (tx) => {
    await tx
      .delete(idempotencyKeys)
      .where(
        and(
          idempotencyWhere(ref),
          or(
            lt(idempotencyKeys.createdAt, new Date(now.getTime() - IDEMPOTENCY_TTL_MS)),
            and(isNull(idempotencyKeys.status), lt(idempotencyKeys.createdAt, new Date(now.getTime() - IN_PROGRESS_MS))),
          ),
        ),
      );
    const [claimed] = await tx
      .insert(idempotencyKeys)
      .values({ ...ref, requestHash, createdAt: now })
      .onConflictDoNothing()
      .returning({ key: idempotencyKeys.key });
    if (claimed) return null;
    const [existing] = await tx.select().from(idempotencyKeys).where(idempotencyWhere(ref));
    return existing ?? null;
  });
}

export async function completeIdempotencyKey(ref: IdempotencyRef, status: number, response: unknown) {
  await withWorkspace(ref, (tx) => tx.update(idempotencyKeys).set({ status, response }).where(idempotencyWhere(ref)));
}

export async function releaseIdempotencyKey(ref: IdempotencyRef) {
  await withWorkspace(ref, (tx) => tx.delete(idempotencyKeys).where(idempotencyWhere(ref)));
}

export async function purgeIdempotencyKeys(ctx: Ctx, now: Date) {
  await withWorkspace(ctx, (tx) =>
    tx.delete(idempotencyKeys).where(and(eq(idempotencyKeys.workspaceId, ctx.workspaceId), lt(idempotencyKeys.createdAt, new Date(now.getTime() - IDEMPOTENCY_TTL_MS)))),
  );
}
