import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SCOPES, type Scope } from "@/lib/scopes";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "../db/client";
import { apiKeys, auditLogs, subscribers, webhookEndpoints, workspaceMembers } from "../db/schema";
import { withWorkspace } from "../db/tenant";
import { AppError } from "../errors";
import { createApiKey, listApiKeys, revokeApiKey, type ApiKeyInput } from "../services/api-keys";
import { hashToken } from "../services/workspaces";
import { errorSchema } from "./contracts";
import { examples } from "./examples";
import { handleApiRequest } from "./handler";
import { buildOpenApi } from "./openapi";
import { operations, type Operation } from "./operations";

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;
type Json = Record<string, unknown> & { data: Json[]; error: { code: string; message: string; field?: string; issues?: { line?: number }[] } };

let owner: User;
let outsider: User;
let ws: Workspace;
let other: Workspace;
let key: string;
let otherKey: string;
const invalidate = vi.fn();

const newKey = async (user: User, workspace: Workspace, scopes: Scope[] = [...SCOPES], expires: ApiKeyInput["expires"] = "never") =>
  (await createApiKey(user.id, workspace.id, { name: "Test", scopes, expires })).key;

async function call(method: string, path: string, options: { key?: string | null; body?: unknown; headers?: Record<string, string>; raw?: string } = {}) {
  const auth: Record<string, string> = options.key === null ? {} : { authorization: `Bearer ${options.key ?? key}` };
  const body = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  const response = await handleApiRequest(new Request(`http://localhost/api/v1${path}`, { method, body, headers: { ...auth, ...options.headers } }), invalidate);
  const text = await response.text();
  return { status: response.status, headers: response.headers, json: (text ? JSON.parse(text) : null) as Json };
}

const create = async (body: Record<string, unknown> = {}, as = key) => {
  const reply = await call("POST", "/updates", { key: as, body: { title: "Dark mode", slug: `u-${crypto.randomUUID()}`, content: "Hello.", ...body } });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return reply.json as Json & { id: string; slug: string };
};

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
  outsider = await createUser("Oscar Outsider");
  ws = await createWorkspaceFor(owner.id, "Acme");
  other = await createWorkspaceFor(outsider.id, "Globex");
  key = await newKey(owner, ws);
  otherKey = await newKey(outsider, other);
});

describe("API keys", () => {
  it("stores only a hash and a short prefix", async () => {
    const { id, key: secret } = await createApiKey(owner.id, ws.id, { name: "CI", scopes: ["updates:read"], expires: "90" });
    expect(secret).toMatch(/^moult_live_[A-Za-z0-9_-]{43}$/);
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
    expect(row.keyHash).toBe(hashToken(secret));
    expect(JSON.stringify(row)).not.toContain(secret.slice(20));
    expect(JSON.stringify(await listApiKeys(owner.id, ws.id))).not.toContain(row.keyHash);
  });

  it("is refused at once when revoked, expired, malformed or missing", async () => {
    const { id, key: secret } = await createApiKey(owner.id, ws.id, { name: "Short", scopes: ["updates:read"], expires: "30" });
    expect((await call("GET", "/updates", { key: secret })).status).toBe(200);
    await db.update(apiKeys).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(apiKeys.id, id));
    expect((await call("GET", "/updates", { key: secret })).status).toBe(401);
    await db.update(apiKeys).set({ expiresAt: null }).where(eq(apiKeys.id, id));
    await revokeApiKey(owner.id, ws.id, id);
    expect((await call("GET", "/updates", { key: secret })).status).toBe(401);
    expect((await call("GET", "/updates", { key: "moult_live_nope" })).status).toBe(401);
    const missing = await call("GET", "/updates", { key: null });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toBe("Bearer");
    expect(errorSchema.safeParse(missing.json).success).toBe(true);
  });

  it("records when a key was last used", async () => {
    const { id, key: secret } = await createApiKey(owner.id, ws.id, { name: "Used", scopes: ["updates:read"], expires: "never" });
    await call("GET", "/updates", { key: secret });
    const [row] = await db.select({ at: apiKeys.lastUsedAt }).from(apiKeys).where(eq(apiKeys.id, id));
    expect(row.at).not.toBeNull();
  });

  it("is managed by owners and admins only, within their workspace", async () => {
    const editor = await createUser("Eddie Editor");
    await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: editor.id, role: "editor" });
    const input: ApiKeyInput = { name: "X", scopes: ["updates:read"], expires: "never" };
    const code = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error as AppError).code);
    expect(await code(createApiKey(editor.id, ws.id, input))).toBe("forbidden");
    expect(await code(createApiKey(outsider.id, ws.id, input))).toBe("not_found");
    const { id } = await createApiKey(owner.id, ws.id, input);
    expect(await code(revokeApiKey(outsider.id, other.id, id))).toBe("not_found");
  });

  it("slows down guessing without touching good keys", async () => {
    const headers = { "x-real-ip": "198.51.100.7" };
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await call("GET", "/updates", { key: "moult_live_guess", headers })).status;
    expect(last).toBe(429);
    expect((await call("GET", "/updates", { headers })).status).toBe(200);
  });
});

/* Every endpoint, against real rows. `target` finds something to act on in a workspace. */
async function target(operation: Operation, as: string) {
  const at = <T,>(path: string, body: unknown) => call("POST", path, { key: as, body }).then((reply) => (expect(reply.status, JSON.stringify(reply.json)).toBe(201), reply.json as T & Json));
  const n = crypto.randomUUID().slice(0, 8);
  const ids: Record<string, string> = {};
  if (operation.path.startsWith("/updates/{id}")) {
    ids.id = (await create({}, as)).id;
    if (operation.id === "unpublishUpdate") await call("POST", `/updates/${ids.id}/publish`, { key: as });
    if (operation.id === "unscheduleUpdate") await call("POST", `/updates/${ids.id}/schedule`, { key: as, body: { scheduledFor: new Date(Date.now() + 3_600_000).toISOString() } });
    if (operation.id === "restoreUpdate") await call("POST", `/updates/${ids.id}/archive`, { key: as });
  } else if (operation.path.startsWith("/products/{id}")) ids.id = (await at<{ id: string }>("/products", { name: `P ${n}` })).id;
  else if (operation.path.startsWith("/categories/{id}")) ids.id = (await at<{ id: string }>("/categories", { name: `C ${n}`, color: "teal" })).id;
  else if (operation.path.startsWith("/tags/{id}")) ids.id = (await at<{ id: string }>("/tags", { name: `t ${n}` })).id;
  else if (operation.path.startsWith("/collections/{id}")) {
    ids.id = (await at<{ id: string }>("/collections", { name: `L ${n}` })).id;
    if (operation.path.includes("{updateId}")) {
      ids.updateId = (await create({}, as)).id;
      if (operation.method === "DELETE") await call("PUT", `/collections/${ids.id}/updates/${ids.updateId}`, { key: as });
    }
  } else if (operation.path.startsWith("/webhooks/{id}")) ids.id = (await at<{ id: string }>("/webhooks", { url: `https://hooks.example.com/${n}`, events: ["update.published"] })).id;
  return ids;
}

function requestFor(operation: Operation, ids: Record<string, string>) {
  const example = examples[operation.id];
  const body = example?.body && operation.id === "scheduleUpdate" ? { scheduledFor: new Date(Date.now() + 3_600_000).toISOString() } : example?.body;
  const path = operation.path.replace(/\{(\w+)\}/g, (_, name: string) => ids[name]);
  return { path: example?.query ? `${path}?${new URLSearchParams(example.query)}` : path, body };
}

describe.each(operations.map((operation) => [operation.id, operation] as const))("%s", (_id, operation) => {
  // Keys are limited per minute; a fresh pair per endpoint keeps this suite independent of that.
  let mine: string;
  let theirs: string;
  beforeAll(async () => {
    // Stay clear of the per-workspace endpoint limit.
    for (const workspace of [ws, other]) await withWorkspace({ workspaceId: workspace.id }, (tx) => tx.delete(webhookEndpoints));
    [mine, theirs] = await Promise.all([newKey(owner, ws), newKey(outsider, other)]);
  });

  it("answers its documented example with its documented shape", async () => {
    const { path, body } = requestFor(operation, await target(operation, mine));
    const reply = await call(operation.method, path, { key: mine, body });
    expect(reply.status, JSON.stringify(reply.json)).toBe(operation.status ?? 200);
    if (operation.response) expect(operation.response.safeParse(reply.json).success).toBe(true);
    else expect(reply.json).toBeNull();
  });

  it("needs its scope", async () => {
    const { path, body } = requestFor(operation, await target(operation, mine));
    const without = await newKey(owner, ws, SCOPES.filter((scope) => scope !== operation.scope));
    const refused = await call(operation.method, path, { key: without, body });
    expect(refused.status).toBe(403);
    expect(refused.json.error.message).toContain(operation.scope);
  });

  it("works with only its scope", async () => {
    const ids = await target(operation, mine);
    const only = await newKey(owner, ws, [operation.scope]);
    const { path, body } = requestFor(operation, ids);
    // Unique names, since the example above already created these.
    const fresh = body && "name" in body ? { ...body, name: `N ${crypto.randomUUID().slice(0, 8)}` } : operation.id === "createUpdate" ? { ...body, slug: crypto.randomUUID() } : body;
    expect((await call(operation.method, path, { key: only, body: fresh })).status).toBe(operation.status ?? 200);
  });

  it.runIf(operation.path.includes("{"))("finds nothing in another workspace", async () => {
    const ids = await target(operation, theirs);
    const { path, body } = requestFor(operation, ids);
    const reply = await call(operation.method, path, { key: mine, body });
    expect(reply.status).toBe(404);
    // And the other workspace still has it, unchanged enough to be found.
    const parent = path.replace(new RegExp(`(${ids.id}).*`), "$1");
    expect((await call("GET", parent, { key: theirs })).status).toBe(200);
  });

  it.runIf(operation.body)("rejects unknown fields and bodies that are not JSON", async () => {
    const { path, body } = requestFor(operation, await target(operation, mine));
    const unknown = await call(operation.method, path, { key: mine, body: { ...body, surprise: true } });
    expect([unknown.status, unknown.json.error.field]).toEqual([422, "surprise"]);
    expect((await call(operation.method, path, { key: mine, raw: "{" })).status).toBe(400);
  });

  it.runIf(operation.query)("rejects unknown and malformed query parameters", async () => {
    expect((await call("GET", `${operation.path}?limit=0`, { key: mine })).status).toBe(422);
    expect((await call("GET", `${operation.path}?nope=1`, { key: mine })).status).toBe(422);
  });
});

describe("updates", () => {
  let k: string;
  beforeAll(async () => {
    k = await newKey(owner, ws);
  });

  it("cannot attach another workspace's product or update", async () => {
    const foreign = (await call("GET", "/products", { key: otherKey })).json.data[0] as Json & { id: string };
    const reply = await call("POST", "/updates", { key: k, body: { title: "X", product: foreign.id } });
    expect([reply.status, reply.json.error.field]).toEqual([422, "product"]);
    const collection = (await call("POST", "/collections", { key: k, body: { name: "Mine" } })).json as Json & { id: string };
    const theirs = await create({}, otherKey);
    expect((await call("PUT", `/collections/${collection.id}/updates/${theirs.id}`, { key: k })).status).toBe(404);
  });

  it("reports every MDX problem with its line", async () => {
    const reply = await call("POST", "/updates", { key: k, body: { title: "Bad", content: "ok\n\n<script>alert(1)</script>\n\n{process.env}" } });
    expect(reply.status).toBe(422);
    expect(reply.json.error.field).toBe("content");
    expect(reply.json.error.issues!.length).toBeGreaterThan(0);
  });

  it("publishes, pushes edits, and does nothing the second time", async () => {
    invalidate.mockClear();
    const { id, slug } = await create({}, k);
    expect(invalidate).not.toHaveBeenCalled();
    const live = await call("POST", `/updates/${id}/publish`, { key: k });
    expect(live.json).toMatchObject({ status: "published", hasUnpublishedChanges: false });
    expect(live.json.url).toContain(slug);
    expect(invalidate).toHaveBeenCalledTimes(1);
    await call("POST", `/updates/${id}/publish`, { key: k });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect((await call("PATCH", `/updates/${id}`, { key: k, body: { content: "New." } })).json.hasUnpublishedChanges).toBe(true);
    expect((await call("POST", `/updates/${id}/publish`, { key: k })).json.hasUnpublishedChanges).toBe(false);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("needs the publish scope to change what readers see", async () => {
    const writer = await newKey(owner, ws, ["updates:write"]);
    const { id } = await create({}, k);
    await call("POST", `/updates/${id}/publish`, { key: k });
    expect((await call("PATCH", `/updates/${id}`, { key: writer, body: { slug: "moved" } })).status).toBe(403);
    expect((await call("PATCH", `/updates/${id}`, { key: writer, body: { title: "Later" } })).status).toBe(200);
    expect((await call("DELETE", `/updates/${id}`, { key: writer })).status).toBe(403);
    expect((await call("POST", `/updates/${id}/archive`, { key: writer })).status).toBe(403);
  });

  it("hides trashed updates", async () => {
    const { id, slug } = await create({}, k);
    expect((await call("DELETE", `/updates/${id}`, { key: k })).status).toBe(204);
    expect((await call("GET", `/updates/${id}`, { key: k })).status).toBe(404);
    expect((await call("GET", `/updates?slug=${slug}`, { key: k })).json.data).toEqual([]);
  });

  it("explains a taken slug", async () => {
    const { slug } = await create({}, k);
    const reply = await call("POST", "/updates", { key: k, body: { title: "Again", slug } });
    expect([reply.status, reply.json.error.code, reply.json.error.field]).toEqual([409, "conflict", "slug"]);
  });

  it("names the key, not a person, in the audit log", async () => {
    const { id } = await create({}, k);
    const rows = await withWorkspace({ workspaceId: ws.id }, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.targetId, id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "update.created", actorId: null });
    expect(rows[0].apiKeyId).not.toBeNull();
  });
});

describe("paging", () => {
  it("walks every row once, for time-ordered and slug-ordered lists", async () => {
    const user = await createUser("Pat Pager");
    const workspace = await createWorkspaceFor(user.id, "Paging");
    const k = await newKey(user, workspace);
    for (let i = 0; i < 5; i++) await create({ tags: [`tag ${i}`] }, k);
    for (const [path, total] of [["/updates", 5], ["/tags", 5], ["/categories", 5]] as const) {
      const seen: unknown[] = [];
      let cursor: string | null = null;
      do {
        const reply = await call("GET", `${path}?limit=2${cursor ? `&cursor=${cursor}` : ""}`, { key: k });
        seen.push(...reply.json.data.map((row) => row.id));
        cursor = reply.json.nextCursor as string | null;
      } while (cursor);
      expect(new Set(seen).size).toBe(total);
      expect(seen).toHaveLength(total);
    }
    const forged = Buffer.from(JSON.stringify({ value: "2026-99-99 00:00:00+00", id: crypto.randomUUID() })).toString("base64url");
    expect((await call("GET", `/updates?cursor=${forged}`, { key: k })).status).toBe(422);
  });
});

describe("subscribers", () => {
  it("lists and counts only this workspace", async () => {
    for (const workspace of [ws, other]) {
      await withWorkspace({ workspaceId: workspace.id }, (tx) => tx.insert(subscribers).values({ workspaceId: workspace.id, email: `reader@${workspace.slug}.test`, status: "active" }));
    }
    const list = await call("GET", "/subscribers");
    expect(list.json.data.map((row) => row.email)).toEqual([`reader@${ws.slug}.test`]);
    expect((await call("GET", "/subscribers/count")).json).toMatchObject({ total: 1, byStatus: { active: 1, pending: 0 } });
  });
});

describe("idempotency keys", () => {
  const send = (k: string, idem: string, body: unknown) => call("POST", "/updates", { key: k, body, headers: { "idempotency-key": idem } });

  it("creates once however often the request is sent", async () => {
    const body = { title: "Once", slug: "only-once" };
    const [first, second] = [await send(key, "a-1", body), await send(key, "a-1", body)];
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.json).toEqual(first.json);
    expect(second.headers.get("idempotency-replayed")).toBe("true");
    const reused = await send(key, "a-1", { title: "Something else" });
    expect(reused.status).toBe(409);
  });

  it("creates once when requests race", async () => {
    const replies = await Promise.all(Array.from({ length: 5 }, () => send(key, "race", { title: "Race", slug: "race" })));
    expect(replies.filter((reply) => reply.status === 201 && !reply.headers.has("idempotency-replayed"))).toHaveLength(1);
    expect((await call("GET", "/updates?slug=race")).json.data).toHaveLength(1);
  });

  it("lets a failed request be fixed and sent again", async () => {
    expect((await send(key, "retry", { title: "R", product: "nope" })).status).toBe(422);
    expect((await send(key, "retry", { title: "R", slug: "retry-ok" })).status).toBe(201);
  });

  it("keeps keys of different API keys apart", async () => {
    expect((await send(key, "shared", { title: "A", slug: "shared-a" })).status).toBe(201);
    const reply = await send(otherKey, "shared", { title: "B", slug: "shared-b" });
    expect(reply.status).toBe(201);
    expect(reply.json.title).toBe("B");
  });
});

describe("the request envelope", () => {
  it("reports limits on every reply and stops at the limit", async () => {
    const k = await newKey(owner, ws, ["updates:read"]);
    const first = await call("GET", "/updates", { key: k });
    expect([first.headers.get("ratelimit-limit"), first.headers.get("ratelimit-remaining")]).toEqual(["120", "119"]);
    let last = first;
    for (let i = 0; i < 120; i++) last = await call("GET", "/nothing", { key: k });
    expect([last.status, last.json.error.code]).toEqual([429, "rate_limited"]);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("answers unknown paths, methods, ids and huge bodies clearly", async () => {
    expect((await call("GET", "/nope")).status).toBe(404);
    const wrong = await call("PUT", "/updates");
    expect([wrong.status, wrong.headers.get("allow")]).toEqual([405, "GET, POST"]);
    expect((await call("GET", "/updates/not-a-uuid")).status).toBe(404);
    expect((await call("POST", "/updates", { raw: JSON.stringify({ title: "x".repeat(1024 * 1024) }) })).status).toBe(413);
  });
});

describe("the OpenAPI document", () => {
  const document = buildOpenApi();
  it("covers every operation and resolves every reference", () => {
    const ids = Object.values(document.paths).flatMap((path) => Object.values(path).map((operation) => operation.operationId));
    expect(ids.sort()).toEqual(operations.map((operation) => operation.id).sort());
    const refs = [...JSON.stringify(document).matchAll(/"\$ref":"#\/components\/schemas\/(\w+)"/g)].map((match) => match[1]);
    expect(refs.length).toBeGreaterThan(20);
    for (const name of refs) expect(document.components.schemas).toHaveProperty(name);
    expect(JSON.stringify(document)).not.toContain("$defs");
    expect(document.components.schemas.Update.properties).toHaveProperty("id");
    expect(document.paths["/updates"].get.parameters.find((parameter) => parameter.name === "limit")?.schema).toMatchObject({ type: "integer", maximum: 100 });
  });

  it("has an example for every request body", () => {
    for (const operation of operations) if (operation.body) expect(examples[operation.id]?.body, operation.id).toBeDefined();
    expect(Object.keys(examples).every((id) => operations.some((operation) => operation.id === id))).toBe(true);
  });
});
