import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/lib/env";
import { DEFAULT_THEME } from "@/lib/theme/schema";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { signDodoEvent, subscriptionEvent, type SubscriptionFields } from "@/test/dodo-fixture";
import { handleApiRequest } from "./api/handler";
import { assertWithinPlan, getEntitlements, type GatedAction } from "./billing/entitlements";
import { GRACE_DAYS, plans } from "./billing/plans";
import { handleDodoWebhook } from "./billing/receiver";
import { db } from "./db/client";
import { auditLogs, billingEvents, domains, emailRecipients, products, subscribers, subscriptions, updates, webhookDeliveries, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import type { Email } from "./email";
import { AppError } from "./errors";
import { createApiKey } from "./services/api-keys";
import { endLapsedPlans, getBilling, openPortal, startCheckout } from "./services/billing";
import { addDomain } from "./services/domains";
import { saveEmailSettings } from "./services/email-settings";
import { startInstall } from "./services/github";
import { getUpdateEmailState } from "./services/email-publishing";
import { routeSiteRequest } from "./services/site-routing";
import { confirmSubscription, hasRoomForSubscribers } from "./services/subscriptions";
import { signEmailToken } from "./email/tokens";
import { createProduct, listProducts, setDefaultProduct, updateProduct } from "./services/taxonomy";
import { getThemeSettings, saveTheme } from "./services/theme";
import { bulkUpdate, createDraft, duplicateUpdate, getUpdate, saveDraft, transitionUpdate } from "./services/updates";
import { createEndpoint } from "./services/webhooks";
import { getMembers, getWorkspaceAccess, inviteMember } from "./services/workspaces";

const outbox = vi.hoisted(() => [] as Email[]);
vi.mock("./email", async (original) => ({ ...(await original<typeof import("./email")>()), sendEmail: async (email: Email) => void outbox.push(email) }));

const dodoCalls = vi.hoisted(() => ({ checkouts: [] as Record<string, unknown>[], portals: [] as unknown[][] }));
vi.mock("./billing/dodo", () => ({
  dodo: () => ({
    checkoutSessions: { create: async (body: Record<string, unknown>) => (dodoCalls.checkouts.push(body), { session_id: "cks_1", checkout_url: "https://test.checkout.example/cks_1" }) },
    customers: { customerPortal: { create: async (...args: unknown[]) => (dodoCalls.portals.push(args), { link: "https://test.portal.example/1" }) } },
  }),
}));

const DAY = 86_400_000;
const SECRET = env.DODO_PAYMENTS_WEBHOOK_KEY!;
const PRO = env.DODO_PAYMENTS_PRODUCT_PRO!;

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;
let owner: User;
let ws: Workspace;
let subscriptionId: string;
/** The clock of the events in a test: each is a minute after the one before. */
let clock: number;
const invalidated: string[] = [];

const at = (days: number) => new Date(Date.now() + days * DAY);
const inWs = <T>(run: Parameters<typeof withWorkspace<T>>[1]) => withWorkspace({ workspaceId: ws.id }, run);
const row = async () => (await db.select().from(subscriptions).where(eq(subscriptions.workspaceId, ws.id)))[0];
const planOf = async () => (await getEntitlements(ws.id)).id;
const refused = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: "forbidden" });

function event(type: string, fields: Partial<SubscriptionFields> = {}, when?: Date) {
  clock += 60_000;
  return subscriptionEvent(type, when ?? new Date(clock), { subscription_id: subscriptionId, customer_id: "cus_1", product_id: PRO, workspace_id: ws.id, status: "active", next_billing_date: at(30), ...fields });
}

function post(message: { body: string; headers: Record<string, string> }) {
  return handleDodoWebhook(new Request("http://localhost/api/webhooks/dodo", { method: "POST", ...message }), (id) => void invalidated.push(id));
}
const send = async (payload: object, id?: string) => (await post(signDodoEvent(SECRET, payload, { id }))).status;
const upgrade = () => send(event("subscription.active"));
/** Ends the plan the way a real one ends. */
const downgrade = () => send(event("subscription.expired", { status: "expired" }));

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
});
beforeEach(async () => {
  ws = await createWorkspaceFor(owner.id, "Acme", "free");
  subscriptionId = `sub_${crypto.randomUUID()}`;
  clock = Date.now() - DAY;
  outbox.length = invalidated.length = dodoCalls.checkouts.length = dodoCalls.portals.length = 0;
});

describe("webhook", () => {
  it("turns Pro on from a signed event, and refreshes the site", async () => {
    expect(await planOf()).toBe("free");
    expect(await upgrade()).toBe(200);
    expect(await planOf()).toBe("pro");
    expect(await row()).toMatchObject({ dodoSubscriptionId: subscriptionId, dodoCustomerId: "cus_1", plan: "pro", status: "active", cancelAtPeriodEnd: false });
    expect(invalidated).toEqual([ws.id]);
    const log = await inWs((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.workspaceId, ws.id), eq(auditLogs.action, "billing.upgraded"))));
    expect(log).toHaveLength(1);
  });

  it("refuses a changed body, a wrong key, an old signature and a missing one, and stores nothing", async () => {
    const good = signDodoEvent(SECRET, event("subscription.active"));
    const statuses = [
      await post({ ...good, body: good.body.replace('"quantity":1', '"quantity":2') }),
      await post(signDodoEvent(`whsec_${Buffer.from("another").toString("base64")}`, event("subscription.active"))),
      await post(signDodoEvent(SECRET, event("subscription.active"), { at: new Date(Date.now() - 3_600_000) })),
      await post({ body: good.body, headers: { "content-type": "application/json" } }),
    ].map((response) => response.status);
    expect(statuses).toEqual([401, 401, 401, 401]);
    expect(await row()).toBeUndefined();
    expect(await db.select().from(billingEvents).where(eq(billingEvents.dodoSubscriptionId, subscriptionId))).toHaveLength(0);
  });

  it("applies a repeated event once", async () => {
    const id = `evt_${crypto.randomUUID()}`;
    const active = event("subscription.active");
    expect(await send(active, id)).toBe(200);
    await downgrade();
    expect(await send(active, id)).toBe(200);
    expect(await planOf()).toBe("free");
    expect(outbox).toHaveLength(1);
  });

  it("applies the same event once when copies arrive together", async () => {
    const id = `evt_${crypto.randomUUID()}`;
    const active = event("subscription.active");
    expect(await Promise.all([send(active, id), send(active, id), send(active, id)])).toEqual([200, 200, 200]);
    expect(await db.select().from(billingEvents).where(eq(billingEvents.eventId, id))).toHaveLength(1);
    expect(invalidated).toEqual([ws.id]);
  });

  it("ignores an event older than the last one applied", async () => {
    const early = event("subscription.active");
    await send(event("subscription.active"));
    await send(event("subscription.expired", { status: "expired" }));
    expect(await send(early)).toBe(200);
    expect(await row()).toMatchObject({ status: "expired", accessUntil: null });
    const outcomes = await db.select({ outcome: billingEvents.outcome }).from(billingEvents).where(eq(billingEvents.dodoSubscriptionId, subscriptionId));
    expect(outcomes.map((entry) => entry.outcome).sort()).toEqual(["applied", "applied", "stale"]);
  });

  it("accepts events it does not know or need", async () => {
    expect(await send({ business_id: "bus_test", type: "something.new", timestamp: new Date().toISOString(), data: { any: "thing" } })).toBe(200);
    expect(await send(event("subscription.active", { workspace_id: crypto.randomUUID() }))).toBe(200);
    expect(await send(event("subscription.active", { workspace_id: "not-a-uuid" }))).toBe(200);
    expect(await planOf()).toBe("free");
  });

  it("fails, so that Dodo repeats it, when the product is not the one configured", async () => {
    const id = `evt_${crypto.randomUUID()}`;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(send(event("subscription.active", { product_id: "pdt_other" }), id)).rejects.toThrow("DODO_PAYMENTS_PRODUCT_PRO");
    quiet.mockRestore();
    // Nothing was recorded, so the repeat is not taken for a duplicate.
    expect(await db.select().from(billingEvents).where(eq(billingEvents.eventId, id))).toHaveLength(0);
  });

  it("never moves a subscription to another workspace", async () => {
    await upgrade();
    const other = await createWorkspaceFor(owner.id, "Other", "free");
    await send(event("subscription.renewed", { workspace_id: other.id }));
    expect((await getEntitlements(other.id)).id).toBe("free");
    expect(await planOf()).toBe("pro");
  });
});

describe("lifecycle", () => {
  it("keeps Pro for seven days after the first failed payment, however often it fails", async () => {
    await upgrade();
    await send(event("subscription.on_hold", { status: "on_hold" }));
    const first = (await row()).accessUntil!;
    expect(Math.round((first.getTime() - clock) / DAY)).toBe(GRACE_DAYS);
    expect(await planOf()).toBe("pro");
    await send(event("subscription.past_due", { status: "past_due" }));
    expect((await row()).accessUntil).toEqual(first);
    expect(outbox.map((mail) => mail.subject)).toEqual([expect.stringMatching(/^Payment for .+ failed$/)]);

    await send(event("subscription.renewed"));
    expect(await row()).toMatchObject({ status: "active" });
    expect((await row()).accessUntil!.getTime()).toBeGreaterThan(at(29).getTime());
  });

  it("ends the plan when the grace period runs out, once, and says so", async () => {
    clock = Date.now() - 9 * DAY;
    await upgrade();
    await send(event("subscription.on_hold", { status: "on_hold" }));
    expect(await planOf()).toBe("free");
    // The event was already older than the grace period, so it was dealt with on arrival.
    expect(await endLapsedPlans()).toEqual([]);

    await db.update(subscriptions).set({ lapsedAt: null }).where(eq(subscriptions.workspaceId, ws.id));
    outbox.length = 0;
    expect(await endLapsedPlans()).toEqual([ws.id]);
    expect(await endLapsedPlans()).toEqual([]);
    expect(outbox.map((mail) => mail.subject)).toEqual([expect.stringContaining("is now on the Free plan")]);
  });

  it("gives nothing for a first payment that fails", async () => {
    await send(event("subscription.failed", { status: "failed" }));
    expect(await planOf()).toBe("free");
    await send(event("subscription.on_hold", { status: "on_hold" }));
    expect(await planOf()).toBe("free");
    expect(outbox).toHaveLength(0);
  });

  it("runs to the end of the paid period after a cancellation", async () => {
    await upgrade();
    await send(event("subscription.updated", { cancel_at_next_billing_date: true, next_billing_date: at(3) }));
    const ending = await row();
    expect(ending).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    // No grace on top: nothing more is owed.
    expect(ending.accessUntil).toEqual(ending.currentPeriodEnd);
    expect(await planOf()).toBe("pro");
    await send(event("subscription.cancelled", { status: "cancelled" }));
    expect(await planOf()).toBe("free");
  });

  it("stops while paused and comes back after", async () => {
    await upgrade();
    await send(event("subscription.paused", { status: "paused" }));
    expect(await planOf()).toBe("free");
    await send(event("subscription.unpaused"));
    expect(await planOf()).toBe("pro");
  });
});

describe("checkout and portal", () => {
  it("starts a checkout for this workspace, for its owner only", async () => {
    expect(await startCheckout(owner, ws)).toBe("https://test.checkout.example/cks_1");
    expect(dodoCalls.checkouts[0]).toMatchObject({ product_cart: [{ product_id: PRO, quantity: 1 }], metadata: { workspace_id: ws.id }, customer: { email: owner.email } });
    // Asking changes nothing: only the webhook does.
    expect(await planOf()).toBe("free");

    const admin = await createUser("Ada Admin");
    await inWs((tx) => tx.insert(workspaceMembers).values({ workspaceId: ws.id, userId: admin.id, role: "admin" }));
    await refused(startCheckout(admin, ws));
    await refused(openPortal(admin.id, ws));
    await refused(getBilling(admin.id, ws.id));
    await expect(startCheckout(await createUser("Oscar Outsider"), ws)).rejects.toMatchObject({ code: "not_found" });
  });

  it("does not sell a second subscription, and opens the portal of the workspace's own customer", async () => {
    await expect(openPortal(owner.id, ws)).rejects.toMatchObject({ code: "not_found" });
    await upgrade();
    await expect(startCheckout(owner, ws)).rejects.toMatchObject({ code: "conflict" });
    expect(await openPortal(owner.id, ws)).toBe("https://test.portal.example/1");
    expect(dodoCalls.portals[0][0]).toBe("cus_1");
    await downgrade();
    await startCheckout(owner, ws);
    expect(dodoCalls.checkouts[0]).toMatchObject({ customer: { customer_id: "cus_1" } });
  });
});

/** Real people in a workspace, in the order they joined. */
async function addMembers(count: number) {
  const people: User[] = [];
  for (let index = 0; index < count; index += 1) {
    const person = await createUser(`Member ${index}`);
    await inWs((tx) => tx.insert(workspaceMembers).values({ workspaceId: ws.id, userId: person.id, role: "admin", createdAt: new Date(Date.now() + index * 1000) }));
    people.push(person);
  }
  return people;
}
const addSubscribers = (count: number) =>
  inWs((tx) => tx.insert(subscribers).values(Array.from({ length: count }, (_, index) => ({ workspaceId: ws.id, email: `reader-${index}@example.test`, status: "active" as const, confirmedAt: new Date(Date.UTC(2026, 0, 1) + index * 1000) }))));
const newProduct = (name: string) => createProduct(owner.id, ws.id, { name, slug: name.toLowerCase(), description: "", accentColor: null, visibility: "public", logoAssetId: null });

describe("every gated action, on both plans", () => {
  const doors: Record<GatedAction, () => Promise<unknown>> = {
    create_product: () => newProduct("Second"),
    invite_member: () => inviteMember(owner.id, ws.id, { email: "new@example.test", role: "editor" }),
    join_workspace: () => assertWithinPlan("join_workspace", ws.id),
    add_subscriber: async () => {
      if (!(await hasRoomForSubscribers(ws.id))) throw new AppError("forbidden", "full");
    },
    add_domain: () => addDomain(owner.id, ws.id, `updates.acme-${crypto.randomUUID().slice(0, 6)}.com`),
    api: () => createApiKey(owner.id, ws.id, { name: "CI", scopes: ["updates:read"], expires: "never" }),
    webhooks: () => createEndpoint(owner.id, ws.id, { url: "https://hooks.example.com/moult", events: ["update.published"] }),
    github: () => startInstall(owner.id, ws),
    ai: () => assertWithinPlan("ai", ws.id),
    hideBadge: () => saveTheme(owner.id, ws.id, { ...DEFAULT_THEME, showBadge: false }),
  };

  it.each(Object.keys(doors) as GatedAction[])("%s", async (action) => {
    // Fill the counted limits of the Free plan, so the next one is one too many.
    await addMembers(plans.free.limits.members! - 1);
    await addSubscribers(plans.free.limits.subscribers!);
    await refused(doors[action]());
    await upgrade();
    const result = await doors[action]().then(
      () => "allowed",
      (error: unknown) => (error instanceof AppError ? error.message : Promise.reject(error)),
    );
    // No GitHub App is configured here, which is only found out after the plan check.
    if (action === "github") expect(result).not.toContain("Pro plan");
    else expect(result).toBe("allowed");
  });

  it("counts open invitations as seats", async () => {
    await inviteMember(owner.id, ws.id, { email: "one@example.test", role: "editor" });
    await inviteMember(owner.id, ws.id, { email: "two@example.test", role: "editor" });
    await refused(inviteMember(owner.id, ws.id, { email: "three@example.test", role: "editor" }));
  });

  it("keeps Pro's own limits", async () => {
    await upgrade();
    await addMembers(plans.pro.limits.members! - 1);
    await refused(inviteMember(owner.id, ws.id, { email: "eleventh@example.test", role: "editor" }));
  });

  it("does not add a confirmed reader past the limit", async () => {
    await saveEmailSettings(owner.id, ws.id, { senderName: "Acme", replyTo: "hi@acme.test", postalAddress: "1 Main Street", emailOnPublish: true, tracking: false, privacyPolicyUrl: "" });
    await addSubscribers(plans.free.limits.subscribers!);
    const [late] = await inWs((tx) => tx.insert(subscribers).values({ workspaceId: ws.id, email: "late@example.test" }).returning());
    const token = signEmailToken({ k: "confirm", w: ws.id, s: late.id, t: Date.now(), from: "page" });
    expect(await confirmSubscription(ws.id, token, "203.0.113.9")).toBe("full");
    await upgrade();
    expect(await confirmSubscription(ws.id, token, "203.0.113.9")).toBeNull();
  });
});

describe("after a downgrade", () => {
  it("keeps every product and update, makes the extra ones read-only, and gives them back", async () => {
    await upgrade();
    const { id: productId } = await newProduct("Second");
    const { id } = await createDraft(owner.id, ws.id, { title: "Dark mode", contentMdx: "It is here." });
    await inWs((tx) => tx.update(updates).set({ productId }).where(eq(updates.id, id)));
    await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
    await downgrade();

    const listed = await listProducts(owner.id, ws.id);
    expect(listed.map(({ name, locked }) => [name, locked])).toEqual([["Acme App", false], ["Second", true]]);
    const update = (await getUpdate(owner.id, ws.id, id))!;
    expect(update.status).toBe("published");
    const { title, slug, summary, contentMdx, categoryId, authorId, version, releaseDate, tags } = update;
    const input = { title, slug, summary, contentMdx, productId, categoryId, authorId, version, releaseDate, tags };
    await refused(saveDraft(owner.id, ws.id, id, input));
    await refused(duplicateUpdate(owner.id, ws.id, id));
    await refused(transitionUpdate(owner.id, ws.id, id, { transition: "publish_changes" }));
    await refused(updateProduct(owner.id, ws.id, productId, { name: "Renamed", slug: "second", description: "", accentColor: null, visibility: "public", logoAssetId: null }));
    expect((await bulkUpdate(owner.id, ws.id, { ids: [id], op: { type: "set_category", categoryId: null } })).results[0].ok).toBe(false);
    // Taking something down is always allowed.
    await transitionUpdate(owner.id, ws.id, id, { transition: "unpublish" });

    // Choosing which product stays editable is allowed, and swaps the two.
    await setDefaultProduct(owner.id, ws.id, productId);
    expect((await listProducts(owner.id, ws.id)).map(({ name, locked }) => [name, locked])).toEqual([["Second", false], ["Acme App", true]]);
    await saveDraft(owner.id, ws.id, id, input);

    await upgrade();
    expect((await listProducts(owner.id, ws.id)).some((product) => product.locked)).toBe(false);
    expect(await inWs((tx) => tx.select().from(products).where(eq(products.workspaceId, ws.id)))).toHaveLength(2);
  });

  it("lets the members who joined last only read", async () => {
    await upgrade();
    const [first, , third] = await addMembers(3);
    await downgrade();
    expect(await getWorkspaceAccess(first.id, ws.slug)).toMatchObject({ role: "admin", overLimit: false });
    expect(await getWorkspaceAccess(third.id, ws.slug)).toMatchObject({ role: "viewer", overLimit: true });
    await refused(createDraft(third.id, ws.id, { title: "No" }));
    await refused(inviteMember(third.id, ws.id, { email: "x@example.test", role: "viewer" }));
    // Their role on record is untouched, and shown to those who manage members.
    const { members } = await getMembers(owner.id, ws.id);
    expect(members.find((member) => member.userId === third.id)).toMatchObject({ role: "admin", overLimit: true });
    await upgrade();
    expect(await getWorkspaceAccess(third.id, ws.slug)).toMatchObject({ role: "admin", overLimit: false });
  });

  it("emails only the subscribers the plan covers, first come first served", async () => {
    await saveEmailSettings(owner.id, ws.id, { senderName: "Acme", replyTo: "hi@acme.test", postalAddress: "1 Main Street", emailOnPublish: true, tracking: false, privacyPolicyUrl: "" });
    await addSubscribers(plans.free.limits.subscribers! + 5);
    const { id } = await createDraft(owner.id, ws.id, { title: "Dark mode", contentMdx: "It is here." });
    const update = (await getUpdate(owner.id, ws.id, id))!;
    expect(await getUpdateEmailState(owner.id, ws.id, update)).toMatchObject({ audience: plans.free.limits.subscribers });
    await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
    const reached = await inWs((tx) => tx.select({ email: subscribers.email }).from(emailRecipients).innerJoin(subscribers, eq(subscribers.id, emailRecipients.subscriberId)).where(eq(emailRecipients.workspaceId, ws.id)));
    expect(reached).toHaveLength(plans.free.limits.subscribers!);
    expect(reached.map(({ email }) => email)).not.toContain(`reader-${plans.free.limits.subscribers}@example.test`);
  });

  it("stops serving the custom domain, says where the site is, and keeps links in old emails alive", async () => {
    const hostname = `updates.acme-${crypto.randomUUID().slice(0, 6)}.com`;
    await upgrade();
    await db.insert(domains).values({ workspaceId: ws.id, hostname, status: "active", verificationToken: "t", activatedAt: new Date() });
    const visit = (host: string, pathname = "/", search = "") => routeSiteRequest({ tenantKey: host.includes("localhost") ? ws.slug : host, host, pathname, search });
    const moultHost = `${ws.slug}.${env.SITES_DOMAIN}`;
    expect(await visit(hostname)).toMatchObject({ kind: "rewrite" });
    expect(await visit(moultHost)).toMatchObject({ kind: "redirect", location: expect.stringContaining(hostname) });

    await downgrade();
    expect(await visit(moultHost)).toMatchObject({ kind: "rewrite" });
    expect(await visit(hostname)).toMatchObject({ kind: "not_found", movedTo: { url: expect.stringContaining(ws.slug) } });
    expect(await visit(hostname, "/unsubscribe", "?token=x")).toEqual({ kind: "rewrite", path: `/sites/${ws.slug}/unsubscribe` });
    expect(await visit(hostname, "/subscribe/preferences", "?token=x")).toMatchObject({ kind: "redirect", temporary: true, location: expect.stringContaining("/subscribe/preferences?token=x") });
    expect(await visit("nobody.example.com")).toEqual({ kind: "not_found", site: null });

    await upgrade();
    expect(await visit(hostname)).toMatchObject({ kind: "rewrite" });
  });

  it("pauses API keys and webhooks without deleting them", async () => {
    await upgrade();
    const { key } = await createApiKey(owner.id, ws.id, { name: "CI", scopes: ["updates:read"], expires: "never" });
    await createEndpoint(owner.id, ws.id, { url: "https://hooks.example.com/moult", events: ["update.created"] });
    const call = () => handleApiRequest(new Request("http://localhost/api/v1/updates", { headers: { authorization: `Bearer ${key}` } }), () => {});
    const queued = () => inWs((tx) => tx.select().from(webhookDeliveries).where(eq(webhookDeliveries.workspaceId, ws.id)));
    expect((await call()).status).toBe(200);
    await downgrade();
    const refusedCall = await call();
    expect(refusedCall.status).toBe(403);
    expect(JSON.stringify(await refusedCall.json())).toContain("Pro plan");
    await createDraft(owner.id, ws.id, { title: "Quiet" });
    expect(await queued()).toHaveLength(0);
    await upgrade();
    expect((await call()).status).toBe(200);
    await createDraft(owner.id, ws.id, { title: "Loud" });
    expect(await queued()).toHaveLength(1);
  });

  it("shows the badge again, and remembers the choice for later", async () => {
    await upgrade();
    await saveTheme(owner.id, ws.id, { ...DEFAULT_THEME, showBadge: false });
    await downgrade();
    expect(await getThemeSettings(owner.id, ws.id)).toMatchObject({ mayHideBadge: false, theme: { showBadge: false } });
    // Saving something else keeps working.
    await saveTheme(owner.id, ws.id, { ...DEFAULT_THEME, showBadge: false, tagline: "News" });
  });
});
