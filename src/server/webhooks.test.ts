import { createHmac } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { subscriberEventSchema, updateEventSchema } from "./api/contracts";
import { db } from "./db/client";
import { updates, webhookDeliveries, webhookEndpoints, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import { AppError } from "./errors";
import { sentInTests } from "./jobs/dispatch";
import { publishDueUpdates } from "./services/scheduler";
import { createDraft, getUpdate, saveDraft, transitionUpdate, trashUpdate } from "./services/updates";
import { attemptDelivery, createEndpoint, listDeliveries, listEndpoints, nextAttempt, redeliver, RETRY_DELAYS_MS, rotateSecret, sendDueDeliveries, sendTestEvent, updateEndpoint } from "./services/webhooks";
import { isPublicAddress, safePost, webhookUrlProblem } from "./webhooks/safe-request";

type Sent = { url: string; headers: Record<string, string>; body: string };

let owner: Awaited<ReturnType<typeof createUser>>;
let ws: Awaited<ReturnType<typeof createWorkspaceFor>>;

/** Verification exactly as the docs tell receivers to do it, written independently of the sender. */
function verify(secret: string, headers: Record<string, string>, body: string, now: number, tolerance = 300) {
  const { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signatures } = headers;
  if (Math.abs(now / 1000 - Number(timestamp)) > tolerance) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace("whsec_", ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  return signatures.split(" ").some((entry) => entry === `v1,${expected}`);
}

/** A receiver that records what it gets and answers as told. */
function receiver(answer: (n: number) => { status: number; body?: string } | Error = () => ({ status: 200 })) {
  const sent: Sent[] = [];
  const send: typeof safePost = async (url, { headers, body }) => {
    sent.push({ url, headers, body });
    const reply = answer(sent.length);
    if (reply instanceof Error) throw reply;
    return { status: reply.status, body: reply.body ?? "" };
  };
  return { sent, send };
}

const endpoint = (events: Parameters<typeof createEndpoint>[2]["events"] = ["update.created", "update.updated", "update.published", "update.scheduled", "update.archived"]) =>
  createEndpoint(owner.id, ws.id, { url: "https://hooks.example.com/moult", events });
const deliveries = async () =>
  withWorkspace({ workspaceId: ws.id }, (tx) => tx.select().from(webhookDeliveries).where(eq(webhookDeliveries.workspaceId, ws.id)).orderBy(webhookDeliveries.createdAt));
const reload = async (id: string) => (await deliveries()).find((row) => row.id === id)!;

async function draft(title = "Dark mode") {
  const { id } = await createDraft(owner.id, ws.id, { title, contentMdx: "It is here." });
  return id;
}

async function edit(id: string, patch: { summary?: string } = {}) {
  const update = (await getUpdate(owner.id, ws.id, id))!;
  const { title, slug, summary, contentMdx, productId, categoryId, authorId, version, releaseDate, tags } = update;
  return saveDraft(owner.id, ws.id, id, { title, slug, summary, contentMdx, productId, categoryId, authorId, version, releaseDate, tags, ...patch });
}

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
});
beforeEach(async () => {
  ws = await createWorkspaceFor(owner.id, "Acme");
  sentInTests.length = 0;
});

describe("events", () => {
  it("records one for each change, with the update as the API shows it", async () => {
    await endpoint();
    const id = await draft();
    await transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: new Date(Date.now() + 3_600_000).toISOString() });
    await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
    await transitionUpdate(owner.id, ws.id, id, { transition: "archive" });
    const rows = await deliveries();
    expect(rows.map((row) => row.event)).toEqual(["update.created", "update.scheduled", "update.published", "update.archived"]);
    for (const row of rows) expect(updateEventSchema.safeParse(row.payload).error).toBeUndefined();
    expect(sentInTests.filter((event) => event.name === "webhook/created")).toHaveLength(4);
  });

  it("covers the scheduler and the trash", async () => {
    await endpoint(["update.published", "update.archived"]);
    const id = await draft();
    const at = new Date(Date.now() + 120_000);
    await transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: at.toISOString() });
    await publishDueUpdates(new Date(at.getTime() + 1000));
    await trashUpdate(owner.id, ws.id, id);
    expect((await deliveries()).map((row) => row.event)).toEqual(["update.published", "update.archived"]);
  });

  it("gathers quick edits into one event with the latest state, and ignores saves that change nothing", async () => {
    await endpoint(["update.updated"]);
    const id = await draft();
    await edit(id);
    expect(await deliveries()).toHaveLength(0);
    await edit(id, { summary: "One" });
    await edit(id, { summary: "Two" });
    const [row, ...rest] = await deliveries();
    expect(rest).toHaveLength(0);
    expect(row.payload).toMatchObject({ data: { update: { summary: "Two" } } });
    expect(row.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 50_000);
    // Once that one is on its way, the next edit is a new event.
    await attemptDelivery(ws.id, row.id, new Date(Date.now() + 61_000), receiver().send);
    await edit(id, { summary: "Three" });
    expect(await deliveries()).toHaveLength(2);
  });

  it("goes only to endpoints that are on and asked for it, in the same workspace", async () => {
    await endpoint(["update.published"]);
    const { id: off } = await endpoint(["update.created"]);
    await updateEndpoint(owner.id, ws.id, off, { enabled: false });
    await draft();
    expect(await deliveries()).toHaveLength(0);
    const outsider = await createUser("Oscar Outsider");
    const elsewhere = await createWorkspaceFor(outsider.id, "Globex");
    await endpoint(["update.created"]);
    await createDraft(outsider.id, elsewhere.id, { title: "Secret" });
    expect(await deliveries()).toHaveLength(0);
  });

  it("leaves no event behind when the change is rolled back", async () => {
    await endpoint();
    await withWorkspace({ workspaceId: ws.id }, async (tx) => {
      const { enqueueUpdateEvent } = await import("./db/queries/webhook-outbox");
      const [row] = await tx.select({ id: updates.id }).from(updates).limit(1);
      if (row) await enqueueUpdateEvent(tx, ws.id, row.id, "update.updated");
      throw new Error("rollback");
    }).catch(() => {});
    expect(await deliveries()).toHaveLength(0);
    expect(sentInTests).toHaveLength(0);
  });

  it("defines subscriber.created for the subscribe flow", () => {
    const now = new Date().toISOString();
    const subscriber = { id: crypto.randomUUID(), email: "a@example.test", status: "active", confirmedAt: now, createdAt: now };
    expect(subscriberEventSchema.safeParse({ type: "subscriber.created", timestamp: now, data: { subscriber } }).success).toBe(true);
  });
});

describe("signatures", () => {
  it("verify as sent, and fail when tampered with, stale or signed by another secret", async () => {
    const { secret } = await endpoint(["update.created"]);
    await draft();
    const { sent, send } = receiver();
    const now = Date.now();
    const [row] = await deliveries();
    await attemptDelivery(ws.id, row.id, new Date(now), send);
    const [{ headers, body }] = sent;
    expect(headers["webhook-id"]).toBe(row.id);
    expect(verify(secret, headers, body, now)).toBe(true);
    expect(verify(secret, headers, body.replace("Dark", "Dork"), now)).toBe(false);
    expect(verify(secret, { ...headers, "webhook-id": "other" }, body, now)).toBe(false);
    expect(verify(secret, headers, body, now + 6 * 60_000)).toBe(false);
    expect(verify("whsec_AAAA", headers, body, now)).toBe(false);
  });

  it("carry both secrets for a day after a rotation, then only the new one", async () => {
    const { id, secret: old } = await endpoint(["update.created"]);
    const { secret } = await rotateSecret(owner.id, ws.id, id);
    await draft();
    await draft();
    const [first, second] = await deliveries();
    const { sent, send } = receiver();
    const later = Date.now() + 25 * 3_600_000;
    await attemptDelivery(ws.id, first.id, new Date(), send);
    await attemptDelivery(ws.id, second.id, new Date(later), send);
    expect([verify(old, sent[0].headers, sent[0].body, Date.now()), verify(secret, sent[0].headers, sent[0].body, Date.now())]).toEqual([true, true]);
    expect([verify(old, sent[1].headers, sent[1].body, later), verify(secret, sent[1].headers, sent[1].body, later)]).toEqual([false, true]);
  });

  it("use a secret that is stored encrypted and never listed", async () => {
    const { id, secret } = await endpoint();
    const [row] = await withWorkspace({ workspaceId: ws.id }, (tx) => tx.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, id)));
    expect(row.secret).not.toContain(secret.slice(6, 20));
    expect(JSON.stringify(await listEndpoints(owner.id, ws.id))).not.toContain(row.secret);
  });
});

describe("delivery", () => {
  it("retries on the schedule, 8 times in about a day, then turns the endpoint off and tells the admins", async () => {
    const admin = await createUser("Ada Admin");
    await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: admin.id, role: "admin" });
    const { id: endpointId } = await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    const { sent, send } = receiver((n) => (n % 2 ? { status: 500, body: "x\0y" } : new Error("connect ECONNREFUSED")));
    const start = Date.now();
    let now = start;
    for (const delay of RETRY_DELAYS_MS) {
      const outcome = await attemptDelivery(ws.id, id, new Date(now), send);
      expect(outcome).toMatchObject({ status: "pending" });
      expect(outcome!.nextAttemptAt!.getTime()).toBe(now + delay);
      // Not due yet: nothing is sent early.
      expect(await attemptDelivery(ws.id, id, new Date(now + delay - 1), send)).toBeNull();
      now += delay;
    }
    expect((await listEndpoints(owner.id, ws.id))[0].enabled).toBe(true);
    expect(await attemptDelivery(ws.id, id, new Date(now), send)).toMatchObject({ status: "failed" });
    expect(sent).toHaveLength(8);
    expect((now - start) / 3_600_000).toBeGreaterThan(23);
    expect((now - start) / 3_600_000).toBeLessThan(25);
    expect(new Set(sent.map((entry) => entry.headers["webhook-id"]))).toEqual(new Set([id]));
    expect(await nextAttempt(ws.id, id)).toBeNull();
    const [after] = await listEndpoints(owner.id, ws.id);
    expect(after).toMatchObject({ id: endpointId, enabled: false });
    expect(after.disabledReason).toContain("a day");
    // Turning it on again clears the slate.
    await updateEndpoint(owner.id, ws.id, endpointId, { enabled: true });
    expect((await listEndpoints(owner.id, ws.id))[0]).toMatchObject({ enabled: true, disabledReason: null, failingSince: null });
  });

  it("stays on while some deliveries succeed", async () => {
    await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    const failing = receiver(() => ({ status: 503 }));
    let now = Date.now();
    for (const delay of RETRY_DELAYS_MS) {
      await attemptDelivery(ws.id, id, new Date(now), failing.send);
      now += delay;
    }
    await draft();
    const other = (await deliveries()).find((row) => row.id !== id)!;
    await attemptDelivery(ws.id, other.id, new Date(now - 1000), receiver().send);
    await attemptDelivery(ws.id, id, new Date(now), failing.send);
    expect((await listEndpoints(owner.id, ws.id))[0].enabled).toBe(true);
  });

  it("is sent once when two runners race", async () => {
    await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    const { sent, send } = receiver();
    await Promise.all(Array.from({ length: 5 }, () => attemptDelivery(ws.id, id, new Date(), send)));
    expect(sent).toHaveLength(1);
    expect(await reload(id)).toMatchObject({ status: "delivered", attempts: 1, responseStatus: 200 });
  });

  it("is retried when a runner dies after claiming it", async () => {
    await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    const { claimDelivery } = await import("./db/queries/webhooks");
    const now = new Date();
    await claimDelivery({ workspaceId: ws.id }, id, now, 60_000);
    expect(await attemptDelivery(ws.id, id, new Date(now.getTime() + 59_000), receiver().send)).toBeNull();
    expect(await attemptDelivery(ws.id, id, new Date(now.getTime() + 60_000), receiver().send)).toMatchObject({ status: "delivered" });
  });

  it("stops at once on 410 Gone", async () => {
    await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    expect(await attemptDelivery(ws.id, id, new Date(), receiver(() => ({ status: 410 })).send)).toMatchObject({ status: "failed" });
    expect((await listEndpoints(owner.id, ws.id))[0].enabled).toBe(false);
  });

  it("treats redirects as failures and does not follow them", async () => {
    await endpoint(["update.created"]);
    await draft();
    const [{ id }] = await deliveries();
    const { sent, send } = receiver(() => ({ status: 302 }));
    expect((await attemptDelivery(ws.id, id, new Date(), send))!.error).toContain("Redirects are not followed");
    expect(sent).toHaveLength(1);
  });

  it("is caught up by the sweep, which respects each schedule", async () => {
    const { id: endpointId } = await endpoint(["update.created", "update.updated"]);
    // The sweep uses the real sender, so point it at an address that is refused before connecting.
    await withWorkspace({ workspaceId: ws.id }, (tx) => tx.update(webhookEndpoints).set({ url: "https://127.0.0.1/hook" }).where(eq(webhookEndpoints.id, endpointId)));
    const id = await draft();
    await edit(id, { summary: "Later" });
    await sendDueDeliveries();
    // The due one was tried and the waiting one was not.
    expect((await deliveries()).map((row) => [row.event, row.attempts])).toEqual([
      ["update.created", 1],
      ["update.updated", 0],
    ]);
  });
});

describe("the dashboard's test and redeliver buttons", () => {
  it("try right away against a real server, and keep a readable log", async () => {
    // The dashboard path uses the real sender; private addresses are refused outside development.
    const { id } = await endpoint(["update.created"]);
    await withWorkspace({ workspaceId: ws.id }, (tx) => tx.update(webhookEndpoints).set({ url: "https://127.0.0.1/hook" }).where(eq(webhookEndpoints.id, id)));
    const outcome = await sendTestEvent(owner.id, ws.id, id);
    expect(outcome).toMatchObject({ status: "failed", nextAttemptAt: null });
    expect(outcome!.error).toContain("reachable from the internet");
    const { items } = await listDeliveries(owner.id, ws.id, id);
    expect(items[0]).toMatchObject({ event: "webhook.test", status: "failed", attempts: 1 });
    // A failing test event never turns the endpoint off.
    expect((await listEndpoints(owner.id, ws.id))[0].enabled).toBe(true);
    const again = await redeliver(owner.id, ws.id, items[0].id);
    expect(again).toMatchObject({ status: "failed" });
    expect((await listDeliveries(owner.id, ws.id, id)).items).toHaveLength(1);
  });

  it("are for owners and admins of the workspace", async () => {
    const { id } = await endpoint();
    const viewer = await createUser("Vera Viewer");
    await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: viewer.id, role: "viewer" });
    const code = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error as AppError).code);
    expect(await code(listEndpoints(viewer.id, ws.id))).toBe("forbidden");
    const outsider = await createUser("Oz");
    const elsewhere = await createWorkspaceFor(outsider.id, "Elsewhere");
    expect(await code(sendTestEvent(outsider.id, elsewhere.id, id))).toBe("not_found");
  });
});

describe("outgoing requests", () => {
  let server: http.Server;
  let port: number;
  let hits = 0;
  beforeAll(async () => {
    server = http.createServer((request, response) => {
      hits++;
      if (request.url === "/slow") return;
      if (request.url === "/big") return void response.end("x".repeat(1_000_000));
      if (request.url === "/redirect") return void response.writeHead(302, { location: "/ok" }).end();
      response.end("ok");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  const options = { headers: {}, body: "{}", timeoutMs: 300, maxResponseBytes: 100 };

  it("knows which addresses are private or reserved", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "not-an-ip"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111"]) expect(isPublicAddress(address), address).toBe(true);
  });

  it("refuses URLs that point inside on their face", () => {
    for (const url of ["http://hooks.example.com", "ftp://hooks.example.com", "https://127.0.0.1", "https://2130706433", "https://0x7f.1", "https://[::1]", "https://[::ffff:7f00:1]", "https://localhost", "https://localhost.", "https://db.internal", "https://printer.local", "https://user:pw@hooks.example.com", "nonsense"]) {
      expect(webhookUrlProblem(url, false), url).not.toBeNull();
    }
    expect(webhookUrlProblem("https://hooks.example.com/a?b=c", false)).toBeNull();
  });

  it("checks what a name resolves to when it connects", async () => {
    const before = hits;
    const to = (...addresses: string[]) =>
      safePost(`https://rebind.example.com:${port}/ok`, { ...options, allowPrivate: false, resolve: (_name, callback) => callback(null, addresses.map((address) => ({ address, family: 4 }))) });
    await expect(to("127.0.0.1")).rejects.toThrow("private or reserved");
    await expect(to("8.8.8.8", "10.0.0.1")).rejects.toThrow("private or reserved");
    await expect(to()).rejects.toThrow("private or reserved");
    expect(hits).toBe(before);
  });

  it("gives up on slow answers, caps big ones and never follows redirects", async () => {
    const local = (path: string) => safePost(`http://127.0.0.1:${port}${path}`, { ...options, allowPrivate: true });
    await expect(local("/slow")).rejects.toThrow("No answer within");
    expect((await local("/big")).body).toHaveLength(100);
    const before = hits;
    expect((await local("/redirect")).status).toBe(302);
    expect(hits).toBe(before + 1);
    expect(await local("/ok")).toEqual({ status: 200, body: "ok" });
  });
});
