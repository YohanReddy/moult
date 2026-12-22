import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { ApiKeyActor } from "@/server/actor";
import { assertWithinPlan } from "@/server/billing/entitlements";
import { claimIdempotencyKey, completeIdempotencyKey, releaseIdempotencyKey } from "@/server/db/queries/api-keys";
import { AppError, ContentError } from "@/server/errors";
import { clientAddress, peekRateLimit, rateLimit, type LimitResult } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { authenticateApiKey } from "@/server/services/api-keys";
import type { ApiErrorCode } from "./contracts";
import { operations, type Operation } from "./operations";

const MAX_BODY_BYTES = 1024 * 1024;
const BASE = "/api/v1";
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,255}$/;

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  too_large: 413,
  invalid: 422,
  rate_limited: 429,
  internal: 500,
};

class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly details: { field?: string; issues?: { message: string; line?: number }[] } = {},
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

const uuid = z.uuid();
const compiled = operations.map((operation) => ({ operation, segments: operation.path.split("/").slice(1) }));

function route(method: string, pathname: string): { operation: Operation; params: Record<string, string> } {
  const parts = pathname.slice(BASE.length).split("/").slice(1);
  const matches = compiled.flatMap(({ operation, segments }) => {
    if (segments.length !== parts.length) return [];
    const params: Record<string, string> = {};
    for (const [index, segment] of segments.entries()) {
      if (segment.startsWith("{")) params[segment.slice(1, -1)] = parts[index];
      else if (segment !== parts[index]) return [];
    }
    return [{ operation, params }];
  });
  // "/subscribers/count" and "/things/{id}" can both fit; the literal path wins.
  matches.sort((a, b) => Object.keys(a.params).length - Object.keys(b.params).length);
  const match = matches.find(({ operation }) => operation.method === method);
  if (!match) {
    if (!matches.length) throw new ApiError("not_found", "There is no such endpoint.");
    const allow = matches.map(({ operation }) => operation.method).join(", ");
    throw new ApiError("method_not_allowed", `This endpoint accepts ${allow}.`, {}, { allow });
  }
  if (Object.values(match.params).some((value) => !uuid.safeParse(value).success)) throw new ApiError("not_found", "Not found. Ids are UUIDs.");
  return match;
}

function validate(schema: z.ZodType, input: unknown) {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  if (issue.code === "unrecognized_keys") throw new ApiError("invalid", `Unknown field: ${issue.keys.join(", ")}.`, { field: issue.keys[0] });
  const field = issue.path.join(".");
  throw new ApiError("invalid", field ? `${field}: ${issue.message}` : issue.message, field ? { field } : {});
}

async function parseBody(request: Request, operation: Operation): Promise<{ raw: string; body: unknown }> {
  const bytes = await readBody(request, MAX_BODY_BYTES);
  if (!bytes) throw new ApiError("too_large", "Keep the request body under 1 MB.");
  const raw = bytes.toString("utf8");
  if (!operation.body) return { raw, body: undefined };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ApiError("bad_request", "Send a JSON body.");
  }
  return { raw, body: validate(operation.body, json) };
}

const limitHeaders = (limit: LimitResult) => ({
  "ratelimit-limit": String(limit.limit),
  "ratelimit-remaining": String(limit.remaining),
  "ratelimit-reset": String(Math.max(0, Math.ceil((limit.resetAt - Date.now()) / 1000))),
});

/** Guessing keys is slowed per address. Callers with a working key are never affected by it. */
async function authenticate(request: Request): Promise<ApiKeyActor> {
  const actor = await authenticateApiKey(request.headers.get("authorization"));
  if (actor) return actor;
  const address = clientAddress(request.headers);
  const failures = await peekRateLimit("api_auth_failure", address);
  if (!failures.ok) throw tooMany(failures);
  await rateLimit("api_auth_failure", address);
  throw new ApiError("unauthenticated", "Send a valid API key: Authorization: Bearer moult_live_…", {}, { "www-authenticate": "Bearer" });
}

const tooMany = (limit: LimitResult) =>
  new ApiError("rate_limited", "Too many requests. Wait and try again.", {}, { ...limitHeaders(limit), "retry-after": String(Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))) });

type Reply = { status: number; body: unknown; headers?: Record<string, string> };

/** Runs `run` once per Idempotency-Key. Successful replies are remembered; failed ones can be retried. */
async function once(request: Request, actor: ApiKeyActor, raw: string, run: () => Promise<Reply>): Promise<Reply> {
  const key = request.headers.get("idempotency-key");
  if (key === null) return run();
  if (!IDEMPOTENCY_KEY.test(key)) throw new ApiError("bad_request", "Idempotency-Key must be 1 to 255 printable characters.");
  const ref = { workspaceId: actor.workspaceId, apiKeyId: actor.apiKeyId, key };
  const hash = createHash("sha256").update(`${request.method} ${new URL(request.url).pathname}\n${raw}`).digest("hex");
  const earlier = await claimIdempotencyKey(ref, hash, new Date());
  if (earlier) {
    if (earlier.requestHash !== hash) throw new ApiError("conflict", "This Idempotency-Key was used for a different request.");
    if (earlier.status === null) throw new ApiError("conflict", "A request with this Idempotency-Key is still running.");
    return { status: earlier.status, body: earlier.response, headers: { "idempotency-replayed": "true" } };
  }
  let reply: Reply;
  try {
    reply = await run();
  } catch (error) {
    await releaseIdempotencyKey(ref);
    throw error;
  }
  await completeIdempotencyKey(ref, reply.status, reply.body);
  return reply;
}

/**
 * Handles one API request, from authentication to the validated response. `invalidateSite` drops the
 * public site's cache after a change readers can see.
 */
export async function handleApiRequest(request: Request, invalidateSite: (workspaceId: string) => void): Promise<Response> {
  const requestId = crypto.randomUUID();
  let headers: Record<string, string> = { "cache-control": "no-store", "x-request-id": requestId };
  try {
    const actor = await authenticate(request);
    const limit = await rateLimit("api", actor.apiKeyId);
    if (!limit.ok) throw tooMany(limit);
    headers = { ...headers, ...limitHeaders(limit) };

    // Keys outlive a downgrade, but do nothing until the workspace is on Pro again.
    await assertWithinPlan("api", actor.workspaceId);

    const url = new URL(request.url);
    const { operation, params } = route(request.method, url.pathname);
    // Services check the scope again for the exact change being made.
    if (!actor.scopes.includes(operation.scope)) throw new ApiError("forbidden", `This API key needs the ${operation.scope} scope.`);
    const query = operation.query ? validate(operation.query, Object.fromEntries(url.searchParams)) : undefined;
    const { raw, body } = request.method === "GET" ? { raw: "", body: undefined } : await parseBody(request, operation);

    const run = async (): Promise<Reply> => {
      const result = await operation.handle({ actor, ws: actor.workspaceId, params, query, body });
      if (result.siteChanged) invalidateSite(actor.workspaceId);
      return { status: operation.status ?? 200, body: operation.response ? operation.response.parse(result.body) : null };
    };
    const reply = operation.idempotent ? await once(request, actor, raw, run) : await run();
    headers = { ...headers, ...reply.headers };
    return reply.status === 204 ? new Response(null, { status: 204, headers }) : Response.json(reply.body, { status: reply.status, headers });
  } catch (error) {
    const known = toApiError(error);
    if (!known) console.error(`[api] ${request.method} ${new URL(request.url).pathname} failed (${requestId})`, error);
    const { code, message, details, headers: extra } = known ?? new ApiError("internal", "Something went wrong on our side. Try again.");
    return Response.json({ error: { code, message, ...details, requestId } }, { status: STATUS[code], headers: { ...headers, ...extra } });
  }
}

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof ContentError) {
    return new ApiError("invalid", error.message, { field: "content", issues: error.issues });
  }
  if (error instanceof AppError) return new ApiError(error.code, error.message, error.field ? { field: API_FIELD[error.field] ?? error.field } : {});
  return null;
}

/** Services name fields after the dashboard's forms; the API uses its own names. */
const API_FIELD: Record<string, string> = { contentMdx: "content", productId: "product", categoryId: "category", authorId: "author" };
