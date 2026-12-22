import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { env } from "@/lib/env";
import { withWorkspace } from "./db/tenant";
import { consentRecords, emailRecipients, emailSends, products, subscribers, subscriptionPreferences, updates, webhookDeliveries, workspaceMembers } from "./db/schema";
import type { BatchResult, Email } from "./email";
import { handleResendWebhook } from "./email/receiver";
import { CONFIRM_TTL_MS, readEmailToken, signEmailToken } from "./email/tokens";
import { continueSends, getUpdateEmailState, listSends, sendNextBatch, sendTestEmail } from "./services/email-publishing";
import { getEmailSettings, saveEmailSettings, type EmailSettingsInput } from "./services/email-settings";
import { browseSubscribers, exportSubscribers, removeSubscriber } from "./services/subscribers";
import { confirmSubscription, openConfirmLink, openPreferences, purgeUnconfirmedSubscribers, requestSubscription, savePreferences, unsubscribe } from "./services/subscriptions";
import { createDraft, transitionUpdate } from "./services/updates";
import { createEndpoint } from "./services/webhooks";
import { signPayload } from "./webhooks/signature";

/*
 * Subscribing, sending and suppression against the real database. The mail provider is replaced by
 * one that remembers idempotency keys the way Resend documents it: the same key with the same body
 * answers again without sending, and with another body is refused because the first one went out.
 */

const provider = vi.hoisted(() => ({
  inbox: [] as Email[],
  keys: new Map<string, { body: string; ids: string[] }>(),
  /** Runs before a batch is taken. Return a result to answer with it instead. */
  before: null as null | ((emails: Email[], key: string) => BatchResult | null),
  /** The provider took the batch, but its answer never arrived. */
  loseAnswer: false,
}));

vi.mock("./email", async (original) => ({
  ...(await original<typeof import("./email")>()),
  sendEmail: async (email: Email) => void provider.inbox.push(email),
  sendEmailBatch: async (emails: Email[], key: string): Promise<BatchResult> => {
    const early = provider.before?.(emails, key);
    if (early) return early;
    const body = JSON.stringify(emails);
    const known = provider.keys.get(key);
    if (known) return { status: "sent", ids: known.body === body ? known.ids : [] };
    const ids = emails.map(() => crypto.randomUUID());
    provider.keys.set(key, { body, ids });
    provider.inbox.push(...emails);
    if (provider.loseAnswer) return { status: "unknown", message: "The connection dropped." };
    return { status: "sent", ids };
  },
}));

/** Row-level security applies to tests too. */
const inWs = <T>(run: Parameters<typeof withWorkspace<T>>[1]) => withWorkspace({ workspaceId: ws.id }, run);

const settings: EmailSettingsInput = { senderName: "Acme", replyTo: "hello@acme.test", postalAddress: "1 Main Street\nSpringfield, 12345", emailOnPublish: true, tracking: false, privacyPolicyUrl: "https://acme.test/privacy" };
const MINUTE = 60_000;

let owner: Awaited<ReturnType<typeof createUser>>;
let ws: Awaited<ReturnType<typeof createWorkspaceFor>>;

const rows = () => inWs((tx) => tx.select().from(subscribers).where(eq(subscribers.workspaceId, ws.id)));
const person = async (email: string) => (await rows()).find((row) => row.email === email)!;
const recipients = () => inWs((tx) => tx.select().from(emailRecipients).where(eq(emailRecipients.workspaceId, ws.id)));
const theSend = async () => (await inWs((tx) => tx.select().from(emailSends).where(eq(emailSends.workspaceId, ws.id))))[0];
const manageToken = (id: string) => signEmailToken({ k: "manage", w: ws.id, s: id });
const tokenIn = (email: Email, path: string) => new RegExp(`${path}\\?token=([\\w.-]+)`).exec(email.text)![1];
const request = (email: string, chosen: string[] = []) => requestSubscription(ws.id, { email, products: chosen, source: "page" });

async function subscribe(email: string, chosen: string[] = []) {
  await request(email, chosen);
  expect(await confirmSubscription(ws.id, tokenIn(provider.inbox.at(-1)!, "/subscribe/confirm"), "203.0.113.9")).toBeNull();
  return person(email);
}

/** Many active subscribers at once, without going through the form for each. */
const addActive = (count: number) => inWs((tx) => tx.insert(subscribers).values(Array.from({ length: count }, (_, i) => ({ workspaceId: ws.id, email: `reader-${i}@example.test`, status: "active" as const, confirmedAt: new Date() }))));

async function publish({ productId, ...input }: { title?: string; contentMdx?: string; productId?: string } = {}) {
  const { id } = await createDraft(owner.id, ws.id, { title: "Dark mode", contentMdx: "It is **here**.", ...input });
  if (productId) await inWs((tx) => tx.update(updates).set({ productId }).where(eq(updates.id, id)));
  await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
  return id;
}

async function addProduct(name: string) {
  const [row] = await inWs((tx) => tx.insert(products).values({ workspaceId: ws.id, name, slug: name.toLowerCase() }).returning());
  return row;
}

const sentTo = () => provider.inbox.map((email) => email.to).sort();
const newInbox = () => (provider.inbox.length = 0);

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
});
beforeEach(async () => {
  Object.assign(provider, { before: null, loseAnswer: false });
  provider.keys.clear();
  newInbox();
  ws = await createWorkspaceFor(owner.id, "Acme");
  await saveEmailSettings(owner.id, ws.id, settings);
});

describe("signed links", () => {
  const s = crypto.randomUUID();
  const confirm = (t: number) => signEmailToken({ k: "confirm", w: ws.id, s, t, from: "page" });

  it("opens an untouched link on its own site only", () => {
    const now = Date.now();
    expect(readEmailToken(confirm(now), ws.id)).toMatchObject({ k: "confirm", s });
    expect(readEmailToken(confirm(now), crypto.randomUUID())).toBe("invalid");
    expect(readEmailToken(confirm(now - CONFIRM_TTL_MS - 1000), ws.id)).toBe("expired");
  });

  it("refuses anything changed or made up", () => {
    const [payload, signature] = manageToken(s).split(".");
    const other = Buffer.from(JSON.stringify({ k: "manage", w: ws.id, s: crypto.randomUUID() })).toString("base64url");
    for (const raw of [undefined, "", "x", payload, `${payload}.`, `${other}.${signature}`, `${payload}.${signature.slice(0, -1)}`, `${payload}.${signature}.x`]) expect(readEmailToken(raw, ws.id)).toBe("invalid");
  });

  it("cannot be used for another purpose", async () => {
    const row = await subscribe("ann@example.test");
    expect(await confirmSubscription(ws.id, manageToken(row.id), "203.0.113.9")).toBe("invalid");
    expect(await unsubscribe(ws.id, signEmailToken({ k: "confirm", w: ws.id, s: row.id, t: Date.now(), from: "page" }))).toBe("invalid");
    expect((await person("ann@example.test")).status).toBe("active");
  });
});

describe("subscribing", () => {
  it("needs the emailed link, then stores the consent and tells webhooks", async () => {
    await createEndpoint(owner.id, ws.id, { url: "https://hooks.example.com/moult", events: ["subscriber.created"] });
    await request("ann@example.test");
    expect((await person("ann@example.test")).status).toBe("pending");
    const email = provider.inbox[0];
    expect(email).toMatchObject({ to: "ann@example.test", replyTo: "hello@acme.test", from: expect.stringMatching(/^"Acme" </) });
    expect(email.headers).toMatchObject({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });

    const token = tokenIn(email, "/subscribe/confirm");
    expect(await openConfirmLink(ws.id, token)).toMatchObject({ active: false, email: "a•••@example.test" });
    expect((await person("ann@example.test")).status).toBe("pending");
    expect(await confirmSubscription(ws.id, token, "203.0.113.9")).toBeNull();
    // Clicking twice records nothing new.
    expect(await confirmSubscription(ws.id, token, "203.0.113.9")).toBeNull();

    const consents = await inWs((tx) => tx.select().from(consentRecords).where(eq(consentRecords.workspaceId, ws.id)));
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({ source: "page", consentText: expect.stringContaining("Acme"), privacyPolicyUrl: "https://acme.test/privacy", privacyPolicyVersion: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
    expect(JSON.stringify(consents)).not.toContain("203.0.113.9");
    expect(await inWs((tx) => tx.select({ event: webhookDeliveries.event }).from(webhookDeliveries).where(eq(webhookDeliveries.workspaceId, ws.id)))).toEqual([{ event: "subscriber.created" }]);
  });

  it("keeps one row per address and changes nothing for someone already subscribed", async () => {
    const web = await addProduct("Web");
    await subscribe("ann@example.test");
    newInbox();
    await request("ann@example.test", [web.id]);
    expect(await rows()).toHaveLength(1);
    expect(await person("ann@example.test")).toMatchObject({ status: "active", allProducts: true });
    expect(provider.inbox.map((email) => email.subject)).toEqual(["You’re already subscribed to Acme"]);
  });

  it("ignores products that cannot be chosen", async () => {
    const hidden = await addProduct("Hidden");
    await inWs((tx) => tx.update(products).set({ visibility: "hidden" }).where(eq(products.id, hidden.id)));
    await request("ann@example.test", [hidden.id, crypto.randomUUID()]);
    expect((await person("ann@example.test")).allProducts).toBe(true);
  });

  it("does not let an old link undo leaving", async () => {
    await request("ann@example.test");
    const token = tokenIn(provider.inbox[0], "/subscribe/confirm");
    await confirmSubscription(ws.id, token, "203.0.113.9");
    const { id } = await person("ann@example.test");
    expect(await unsubscribe(ws.id, manageToken(id))).toBeNull();
    expect(await unsubscribe(ws.id, manageToken(id))).toBeNull();
    expect(await confirmSubscription(ws.id, token, "203.0.113.9")).toBe("expired");
    expect((await person("ann@example.test")).status).toBe("unsubscribed");
  });

  it("does nothing before the sender details are filled in", async () => {
    const bare = await createWorkspaceFor(owner.id, "Bare");
    await requestSubscription(bare.id, { email: "ann@example.test", products: [], source: "page" });
    expect(provider.inbox).toEqual([]);
    expect(await getEmailSettings(owner.id, bare.id)).toBeNull();
    await expect(saveEmailSettings(owner.id, bare.id, { ...settings, postalAddress: " " })).rejects.toMatchObject({ field: "postalAddress" });
  });

  it("deletes requests nobody confirmed, and only those", async () => {
    await subscribe("ann@example.test");
    await request("bob@example.test");
    await purgeUnconfirmedSubscribers(new Date());
    expect(await rows()).toHaveLength(2);
    await purgeUnconfirmedSubscribers(new Date(Date.now() + CONFIRM_TTL_MS + MINUTE));
    expect((await rows()).map((row) => row.email)).toEqual(["ann@example.test"]);
  });
});

describe("preferences", () => {
  it("changes products and refuses an empty choice", async () => {
    const web = await addProduct("Web");
    const { id } = await subscribe("ann@example.test");
    const token = manageToken(id);
    expect(await savePreferences(ws.id, token, { all: false, products: [] })).toBe("no_products");
    expect(await savePreferences(ws.id, token, { all: false, products: [web.id] })).toBeNull();
    expect(await openPreferences(ws.id, token)).toMatchObject({ allProducts: false, productIds: [web.id], email: "a•••@example.test" });
    expect(await savePreferences(ws.id, token, { all: true, products: [] })).toBeNull();
    expect(await inWs((tx) => tx.select().from(subscriptionPreferences).where(eq(subscriptionPreferences.workspaceId, ws.id)))).toEqual([]);
  });
});

describe("the update email", () => {
  it("has what mailbox providers and the law ask for, and nothing raw from the content", async () => {
    const { id } = await subscribe("ann@example.test");
    newInbox();
    await publish({ title: "Dark <mode> & more", contentMdx: '## Themes\n\nPick 1 \\< 2 and `<script>alert(1)</script>`.\n\n<Callout type="info">\nLook [here](https://example.com/a?b=1&c=2)\n</Callout>' });
    await continueSends();
    expect(provider.inbox).toHaveLength(1);
    const [email] = provider.inbox;
    const token = manageToken(id);
    expect(email.subject).toBe("Dark <mode> & more");
    expect(email.headers).toEqual({ "List-Unsubscribe": expect.stringMatching(/^<http\S+\/unsubscribe\?token=\S+>$/), "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(email.headers!["List-Unsubscribe"]).toContain(token);
    expect(email.html).not.toMatch(/<script|<mode>|<Callout/i);
    expect(email.html).toContain("&lt;script&gt;");
    for (const part of [email.html!, email.text]) {
      expect(part).toContain("1 Main Street");
      expect(part).toContain(`/unsubscribe?token=${token}`);
      expect(part).toContain(`/subscribe/preferences?token=${token}`);
      expect(part).toContain("https://example.com/a?b=1");
      expect(part).not.toContain("token-");
    }
    expect(email.text).toContain("Themes");
    expect(email.text).not.toMatch(/<\/?(p|div|h2|table)\b/);
  });

  it("goes only to active subscribers of the update's product", async () => {
    const web = await addProduct("Web");
    const mobile = await addProduct("Mobile");
    await subscribe("all@example.test");
    await subscribe("web@example.test", [web.id]);
    await subscribe("mobile@example.test", [mobile.id]);
    await request("pending@example.test");
    await unsubscribe(ws.id, manageToken((await subscribe("gone@example.test")).id));
    newInbox();
    await publish({ productId: web.id });
    await continueSends();
    expect(sentTo()).toEqual(["all@example.test", "web@example.test"]);
  });

  it("follows the setting, the update's own choice and the release date", async () => {
    await subscribe("ann@example.test");
    const state = (update: { releaseDate: string | null; emailSubscribers: boolean | null }) => getUpdateEmailState(owner.id, ws.id, { id: crypto.randomUUID(), productId: crypto.randomUUID(), ...update });
    expect(await state({ releaseDate: null, emailSubscribers: null })).toMatchObject({ ready: true, byDefault: true, audience: 1 });
    expect(await state({ releaseDate: "2020-01-01", emailSubscribers: null })).toMatchObject({ byDefault: false, backdated: true });
    await saveEmailSettings(owner.id, ws.id, { ...settings, emailOnPublish: false });
    newInbox();
    await publish();
    await continueSends();
    expect(provider.inbox).toEqual([]);
  });

  it("sends a test to the signed-in person only", async () => {
    await subscribe("ann@example.test");
    newInbox();
    const { id } = await createDraft(owner.id, ws.id, { title: "Dark mode", contentMdx: "Soon." });
    await sendTestEmail(owner.id, ws.id, id);
    expect(provider.inbox).toHaveLength(1);
    expect(provider.inbox[0]).toMatchObject({ to: owner.email, subject: "[Test] Dark mode" });
    const token = tokenIn(provider.inbox[0], "/subscribe/preferences");
    expect(await openPreferences(ws.id, token)).toEqual({ problem: "test" });
    expect(await recipients()).toEqual([]);
  });
});

describe("sending to everyone exactly once", () => {
  const everyone = Array.from({ length: 230 }, (_, i) => `reader-${i}@example.test`).sort();
  let send: string;
  const step = (now = new Date()) => sendNextBatch(ws.id, send, now);
  const later = () => new Date(Date.now() + 5 * MINUTE);
  const finish = async (now?: Date) => {
    while ((await step(now)) === "more");
  };

  beforeEach(async () => {
    await addActive(230);
    await publish();
    send = (await theSend()).id;
  });

  it("carries on where an interrupted run stopped", async () => {
    await step();
    expect(provider.inbox).toHaveLength(100);
    await finish();
    expect(sentTo()).toEqual(everyone);
    await finish();
    await continueSends();
    expect(provider.inbox).toHaveLength(230);
    expect((await theSend()).status).toBe("sent");
  });

  it("survives a crash before the provider answered, whether or not the batch went out", async () => {
    provider.before = () => {
      throw new Error("The process died.");
    };
    await expect(step()).rejects.toThrow();
    provider.before = null;
    provider.loseAnswer = true;
    await expect(step()).rejects.toThrow();
    provider.loseAnswer = false;
    expect(provider.inbox).toHaveLength(100);
    // Nobody touches the two open batches until their claim runs out.
    await finish();
    expect(provider.inbox).toHaveLength(130);
    await finish(later());
    expect(sentTo()).toEqual(everyone);
    expect((await recipients()).every((row) => row.status === "sent")).toBe(true);
  });

  it("does not resend a batch that changed because someone left in between", async () => {
    provider.loseAnswer = true;
    await expect(step()).rejects.toThrow();
    provider.loseAnswer = false;
    const reached = provider.inbox[0].to;
    await unsubscribe(ws.id, manageToken((await person(reached)).id));
    await finish(later());
    expect(sentTo()).toEqual(everyone);
  });

  it("shares the work between runners", async () => {
    await Promise.all([finish(), finish(), finish()]);
    expect(sentTo()).toEqual(everyone);
  });

  it("puts a batch back when the provider is busy", async () => {
    provider.before = () => ({ status: "retry", message: "Too many requests" });
    await expect(step()).rejects.toThrow("Too many requests");
    expect((await recipients()).every((row) => row.status === "pending")).toBe(true);
    provider.before = null;
    await finish();
    expect(sentTo()).toEqual(everyone);
  });

  it("isolates an address the provider refuses, also across a crash", async () => {
    const bad = "reader-7@example.test";
    let singles = 0;
    provider.before = (emails) => {
      if (emails.some((email) => email.to === bad)) return { status: "rejected", message: "Invalid address" };
      if (emails.length === 1 && ++singles === 5) provider.loseAnswer = true;
      return null;
    };
    await expect(finish()).rejects.toThrow("The connection dropped.");
    provider.loseAnswer = false;
    await finish();
    await finish(later());
    expect(sentTo()).toEqual(everyone.filter((email) => email !== bad));
    expect((await recipients()).filter((row) => row.status === "failed")).toHaveLength(1);
    expect((await theSend()).status).toBe("sent");
  });

  it("gives up on a batch once the provider has forgotten its key", async () => {
    provider.loseAnswer = true;
    await expect(step()).rejects.toThrow();
    provider.loseAnswer = false;
    provider.keys.clear();
    await finish(new Date(Date.now() + 24 * 60 * MINUTE));
    expect(sentTo()).toEqual(everyone);
    expect((await recipients()).filter((row) => row.status === "failed")).toHaveLength(100);
  });

  it("stops when the update is taken down, and later reaches only the rest", async () => {
    await step();
    const { updateId } = await theSend();
    await transitionUpdate(owner.id, ws.id, updateId, { transition: "unpublish" });
    await finish();
    expect(provider.inbox).toHaveLength(100);
    expect((await theSend()).status).toBe("cancelled");
    await transitionUpdate(owner.id, ws.id, updateId, { transition: "publish" });
    await finish();
    expect(sentTo()).toEqual(everyone);
    // A finished send stays finished.
    await transitionUpdate(owner.id, ws.id, updateId, { transition: "unpublish" });
    await transitionUpdate(owner.id, ws.id, updateId, { transition: "publish" });
    await continueSends();
    expect(provider.inbox).toHaveLength(230);
  });
});

describe("delivery events", () => {
  const post = (type: string, data: object, opts: { at?: number; secret?: string; body?: string } = {}) => {
    const body = JSON.stringify({ type, created_at: "2026-12-01T10:00:00.000Z", data });
    const timestamp = Math.floor((opts.at ?? Date.now()) / 1000);
    const signature = signPayload(opts.secret ?? env.RESEND_WEBHOOK_SECRET!, "msg_1", timestamp, body);
    return handleResendWebhook(
      new Request("http://localhost/api/webhooks/resend", {
        method: "POST",
        headers: { "svix-id": "msg_1", "svix-timestamp": String(timestamp), "svix-signature": signature, "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 250)}` },
        body: opts.body ?? body,
      }),
    );
  };

  async function sent(emails: string[]) {
    for (const email of emails) await subscribe(email);
    newInbox();
    await publish();
    await continueSends();
    return Object.fromEntries(provider.inbox.map((email) => [email.to, email.tags!]));
  }
  const stats = async () => (await listSends(owner.id, ws.id, { limit: 1 })).items[0];

  it("suppresses permanent bounces and complaints, and no later send reaches them", async () => {
    const tags = await sent(["ann@example.test", "bob@example.test", "cat@example.test", "dan@example.test"]);
    await post("email.delivered", { tags: tags["ann@example.test"] });
    for (let i = 0; i < 2; i++) await post("email.bounced", { tags: tags["bob@example.test"], bounce: { type: "Permanent", message: "No such user" } });
    await post("email.complained", { tags: tags["cat@example.test"] });
    await post("email.bounced", { tags: tags["dan@example.test"], bounce: { type: "Temporary", message: "Mailbox full" } });
    expect(await stats()).toMatchObject({ delivered: 1, bounced: 1, complained: 1, failed: 1 });
    expect((await rows()).map((row) => `${row.email} ${row.status}`).sort()).toEqual(["ann@example.test active", "bob@example.test bounced", "cat@example.test complained", "dan@example.test active"]);

    newInbox();
    await request("bob@example.test");
    expect(provider.inbox).toEqual([]);
    await publish({ title: "Second" });
    await continueSends();
    expect(sentTo()).toEqual(["ann@example.test", "dan@example.test"]);
  });

  it("suppresses an address whose confirmation email bounced", async () => {
    await request("typo@example.test");
    await post("email.bounced", { tags: provider.inbox[0].tags, bounce: { type: "Permanent" } });
    expect((await person("typo@example.test")).status).toBe("bounced");
  });

  it("keeps opens and clicks only for people who agreed", async () => {
    await subscribe("before@example.test");
    await saveEmailSettings(owner.id, ws.id, { ...settings, tracking: true });
    const tags = await sent(["after@example.test"]);
    const from = Object.fromEntries(provider.inbox.map((email) => [email.to, email.from]));
    expect(from["after@example.test"]).toContain("track.moult.test");
    expect(from["before@example.test"]).not.toContain("track.moult.test");
    for (const address of ["before@example.test", "after@example.test"]) {
      await post("email.opened", { tags: tags[address] });
      await post("email.clicked", { tags: tags[address], click: { link: "https://example.com" } });
    }
    expect(await stats()).toMatchObject({ tracking: true, tracked: 1, opened: 1, clicked: 1 });
  });

  it("refuses events that are forged, changed or old", async () => {
    const tags = await sent(["ann@example.test"]);
    const data = { tags: tags["ann@example.test"] };
    expect((await post("email.complained", data, { secret: "whsec_b3RoZXI=" })).status).toBe(401);
    expect((await post("email.complained", data, { at: Date.now() - 10 * MINUTE })).status).toBe(401);
    expect((await post("email.delivered", data, { body: JSON.stringify({ type: "email.complained", created_at: "2026-12-01T10:00:00Z", data }) })).status).toBe(401);
    expect((await person("ann@example.test")).status).toBe("active");
    expect((await post("email.delivered", {})).status).toBe(200);
  });
});

describe("the dashboard", () => {
  it("lists, filters, exports and erases", async () => {
    const web = await addProduct("Web");
    const mobile = await addProduct("Mobile");
    await subscribe("ann@example.test");
    await subscribe("bob_1@example.test", [web.id]);
    await request("cat@example.test");
    const emails = async (query: Parameters<typeof browseSubscribers>[2]) => (await browseSubscribers(owner.id, ws.id, query)).items.map((row) => row.email).sort();
    expect(await emails({ status: "active" })).toEqual(["ann@example.test", "bob_1@example.test"]);
    expect(await emails({ q: "B_1" })).toEqual(["bob_1@example.test"]);
    expect(await emails({ q: "%" })).toEqual([]);
    expect(await emails({ product: mobile.id, status: "active" })).toEqual(["ann@example.test"]);
    expect(await emails({ status: "nonsense", product: "nonsense" })).toHaveLength(3);

    const csv = await exportSubscribers(owner.id, ws.id, { status: "active" });
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).toMatch(/bob_1@example\.test,active,Web,/);

    const { id } = await person("ann@example.test");
    await removeSubscriber(owner.id, ws.id, id);
    expect((await rows()).map((row) => row.email)).not.toContain("ann@example.test");
    expect(await inWs((tx) => tx.select().from(consentRecords).where(eq(consentRecords.subscriberId, id)))).toEqual([]);
    expect(await openPreferences(ws.id, manageToken(id))).toEqual({ problem: "gone" });
  });

  it("is closed to editors and to other workspaces", async () => {
    const editor = await createUser("Ed Editor");
    await inWs((tx) => tx.insert(workspaceMembers).values({ workspaceId: ws.id, userId: editor.id, role: "editor" }));
    const outsider = await createUser("Otto Outsider");
    const elsewhere = await createWorkspaceFor(outsider.id, "Elsewhere");
    const { id } = await subscribe("ann@example.test");
    for (const user of [editor, outsider]) {
      await expect(browseSubscribers(user.id, ws.id, {})).rejects.toThrow();
      await expect(exportSubscribers(user.id, ws.id, {})).rejects.toThrow();
      await expect(removeSubscriber(user.id, ws.id, id)).rejects.toThrow();
      await expect(listSends(user.id, ws.id, { limit: 1 })).rejects.toThrow();
      await expect(saveEmailSettings(user.id, ws.id, settings)).rejects.toThrow();
    }
    await expect(removeSubscriber(outsider.id, elsewhere.id, id)).rejects.toMatchObject({ code: "not_found" });
    // A link from one site means nothing on another.
    expect(await unsubscribe(elsewhere.id, manageToken(id))).toBe("invalid");
    expect((await person("ann@example.test")).status).toBe("active");
  });
});
