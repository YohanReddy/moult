import { and, eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { handleCollect } from "./collect";
import { db } from "./db/client";
import { analyticsDaily, analyticsEvents, analyticsSalts, emailRecipients, emailSends, subscribers } from "./db/schema";
import { markSent, recordDeliveryEvent } from "./db/queries/email-sends";
import { withWorkspace } from "./db/tenant";
import { signEmailToken } from "./email/tokens";
import { getAnalytics, getUpdateStats, isBot, recordVisit, rollUpAnalytics } from "./services/analytics";
import { saveEmailSettings } from "./services/email-settings";
import { confirmSubscription, unsubscribe } from "./services/subscriptions";
import { createDraft, getUpdate, transitionUpdate } from "./services/updates";
import { siteUrl } from "./site-url";

// "use cache" is a build feature of Next.js. Here every read goes to the database.
vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), cacheTag: () => {}, cacheLife: () => {} }));

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const ADDRESS = "203.0.113.77";

type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;
let owner: Awaited<ReturnType<typeof createUser>>;
let ws: Workspace;
let live: { id: string; slug: string };
let draft: { id: string; slug: string };

const inWs = <T>(run: Parameters<typeof withWorkspace<T>>[1]) => withWorkspace({ workspaceId: ws.id }, run);
const events = () => inWs((tx) => tx.select().from(analyticsEvents).where(eq(analyticsEvents.workspaceId, ws.id)).orderBy(analyticsEvents.id));

function collect(report: unknown, headers: Record<string, string> = {}, tenantKey = ws.slug) {
  const request = new Request(siteUrl(ws.slug, "/api/collect"), {
    method: "POST",
    headers: { "content-type": "text/plain", "user-agent": CHROME, "x-real-ip": ADDRESS, "x-vercel-ip-country": "DE", ...headers },
    body: typeof report === "string" ? report : JSON.stringify(report),
  });
  return handleCollect(request, tenantKey);
}

async function publish(title: string) {
  const { id } = await createDraft(owner.id, ws.id, { title, contentMdx: "It is here." });
  await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
  return { id, slug: (await getUpdate(owner.id, ws.id, id))!.slug };
}

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
});
beforeEach(async () => {
  ws = await createWorkspaceFor(owner.id, "Acme");
  live = await publish("Dark mode");
  const { id } = await createDraft(owner.id, ws.id, { title: "Secret plan" });
  draft = { id, slug: (await getUpdate(owner.id, ws.id, id))!.slug };
});

describe("collecting", () => {
  it("records pages, updates, searches and the widget", async () => {
    expect((await collect({ type: "page_view", path: "/", referrer: "https://www.news.example/item?id=1" })).status).toBe(204);
    await collect({ type: "page_view", path: `/${live.slug}` }, { "user-agent": IPHONE });
    await collect({ type: "search", query: "  Dark   MODE " });
    await collect({ type: "search", query: "kubernetes" });
    await collect({ type: "widget_open" });
    await collect({ type: "widget_click", update: live.id });
    const [home, update, found, nothing, open, click] = await events();
    expect(home).toMatchObject({ type: "page_view", path: "/", referrerHost: "news.example", country: "DE", device: "desktop", updateId: null });
    expect(update).toMatchObject({ type: "update_view", updateId: live.id, path: `/${live.slug}`, referrerHost: null, device: "mobile" });
    expect(update.productId).not.toBeNull();
    expect(found).toMatchObject({ type: "search", props: { query: "dark mode", results: 1 } });
    expect(nothing).toMatchObject({ type: "search", props: { query: "kubernetes", results: 0 } });
    expect(open).toMatchObject({ type: "widget_open" });
    expect(click).toMatchObject({ type: "widget_click", updateId: live.id });
  });

  it("counts nothing for bots, or for readers who ask not to be counted", async () => {
    const view = { type: "page_view", path: "/" };
    const statuses = [
      await collect(view, { dnt: "1" }),
      await collect(view, { "sec-gpc": "1" }),
      await collect(view, { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
      await collect(view, { "user-agent": "" }),
    ].map((response) => response.status);
    expect(statuses).toEqual([204, 204, 204, 204]);
    expect(await events()).toEqual([]);
  });

  it.each([
    ["curl/8.4.0", true],
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)", true],
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/148.0.0.0 Safari/537.36", true],
    ["facebookexternalhit/1.1", true],
    ["Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36", false],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0", false],
    [IPHONE, false],
  ])("knows a bot: %s", (userAgent, bot) => expect(isBot(userAgent)).toBe(bot));

  it("drops what is unknown, unpublished or malformed", async () => {
    const other = await createWorkspaceFor(owner.id, "Other");
    for (const report of [
      { type: "page_view", path: "/no-such-update" },
      { type: "page_view", path: `/${draft.slug}` },
      { type: "page_view", path: "/collections/none" },
      { type: "page_view", path: "/subscribe/confirm" },
      { type: "page_view", path: "/%E0%A4%A" },
      { type: "page_view", path: "relative" },
      { type: "widget_click", update: draft.id },
      { type: "widget_click", update: crypto.randomUUID() },
      { type: "search", query: "  " },
      { type: "search", query: "jane@example.test" },
      { type: "email_opened" },
      { type: "subscribe" },
      "not json",
      `{"type":"page_view","path":"/","referrer":"${"x".repeat(5000)}"}`,
    ])
      expect((await collect(report)).status).toBe(204);
    expect(await events()).toEqual([]);
    expect((await collect({ type: "page_view", path: "/" }, {}, "no-such-site")).status).toBe(404);
    // Another workspace's update does not count here.
    ws = other;
    await collect({ type: "widget_click", update: live.id });
    expect(await events()).toEqual([]);
  });

  it("does not take the site's own pages for a referrer", async () => {
    await collect({ type: "page_view", path: "/", referrer: siteUrl(ws.slug, "/dark-mode") });
    await collect({ type: "page_view", path: "/", referrer: "android-app://com.example" });
    expect((await events()).map((event) => event.referrerHost)).toEqual([null, null]);
  });

  it("limits how much one address can report", async () => {
    const from = { "x-real-ip": `198.51.100.${Math.floor(Math.random() * 250)}` };
    const statuses = await Promise.all(Array.from({ length: 305 }, () => collect("not json", from).then((response) => response.status)));
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  });
});

describe("privacy", () => {
  it("stores no address, no browser name and no full referrer", async () => {
    await collect({ type: "page_view", path: `/${live.slug}`, referrer: "https://intranet.example/people/jane?token=abc" });
    const [stored] = await inWs((tx) => tx.execute<{ all: string }>(sql`select string_agg(e::text, ' ') as "all" from analytics_events e`));
    for (const secret of [ADDRESS, "Macintosh", "Chrome", "jane", "token"]) expect(stored.all).not.toContain(secret);
    expect(stored.all).toContain("intranet.example");
  });

  it("gives one person one code per day and workspace, and forgets the salt afterwards", async () => {
    const source = { address: ADDRESS, userAgent: CHROME, country: null, siteHosts: [] };
    const visit = { type: "page_view", path: "/" };
    const first = new Date("2026-03-01T10:00:00Z");
    const next = new Date("2026-03-02T10:00:00Z");
    await recordVisit(ws.id, visit, source, first);
    await recordVisit(ws.id, visit, source, first);
    await recordVisit(ws.id, visit, { ...source, address: "203.0.113.78" }, first);
    await recordVisit(ws.id, visit, source, next);
    const [a, again, b, tomorrow] = (await events()).map((event) => event.visitor);
    expect(again).toBe(a);
    expect(new Set([a, b, tomorrow]).size).toBe(3);

    const other = await createWorkspaceFor(owner.id, "Other");
    await recordVisit(other.id, visit, source, next);
    ws = other;
    expect((await events())[0].visitor).not.toBe(tomorrow);

    await rollUpAnalytics(next);
    expect((await db.select().from(analyticsSalts).where(eq(analyticsSalts.day, "2026-03-01")))).toEqual([]);
  });
});

describe("totals", () => {
  const source = (n: number, userAgent = CHROME) => ({ address: `192.0.2.${n}`, userAgent, country: n % 2 ? "DE" : "FR", siteHosts: [] });
  const on = (date: string) => new Date(`${date}T12:00:00Z`);
  const query = { from: "2026-03-02", to: "2026-03-04" };
  const today = on("2026-03-04");

  /** Known by hand: day, reader, what they did. */
  async function browse() {
    const home = { type: "page_view", path: "/", referrer: "https://news.example/" };
    const update = { type: "page_view", path: `/${live.slug}` };
    await recordVisit(ws.id, home, source(1), on("2026-03-01"));
    await recordVisit(ws.id, home, source(1), on("2026-03-02"));
    await recordVisit(ws.id, update, source(1), on("2026-03-02"));
    await recordVisit(ws.id, update, source(1), on("2026-03-02"));
    await recordVisit(ws.id, update, source(2), on("2026-03-02"));
    // The last and the first moment of two days.
    await recordVisit(ws.id, home, source(3), new Date("2026-03-02T23:59:59.999Z"));
    await recordVisit(ws.id, home, source(3), new Date("2026-03-03T00:00:00.000Z"));
    await recordVisit(ws.id, { type: "search", query: "kubernetes" }, source(1), on("2026-03-03"));
    await recordVisit(ws.id, { type: "search", query: "dark" }, source(2), on("2026-03-03"));
    await recordVisit(ws.id, { type: "widget_open" }, source(4), on("2026-03-04"));
    await recordVisit(ws.id, { type: "widget_click", update: live.id }, source(4), on("2026-03-04"));
    await recordVisit(ws.id, update, source(4, IPHONE), on("2026-03-04"));
  }

  const expected = {
    empty: false,
    range: "custom",
    totals: { views: 7, visitors: 5, searches: 2, searchesEmpty: 1, widgetOpens: 1, widgetClicks: 1 },
    before: { views: 1, visitors: 1, searches: 0 },
    daily: [
      { day: "2026-03-02", views: 5, visitors: 3 },
      { day: "2026-03-03", views: 1, visitors: 1 },
      { day: "2026-03-04", views: 1, visitors: 1 },
    ],
    updates: [{ label: "Dark mode", events: 4 }],
    referrers: [{ id: "news.example", events: 3 }],
    countries: [{ id: "DE", events: 5 }, { id: "FR", events: 2 }],
    devices: [{ id: "desktop", events: 6 }, { id: "mobile", events: 1 }],
    searches: [{ id: "dark", events: 1 }, { id: "kubernetes", events: 1 }],
    emptySearches: [{ id: "kubernetes", events: 1 }],
    widgetUpdates: [{ label: "Dark mode", events: 1 }],
  };

  it("adds up a known set of events, the same before and after the rollup", async () => {
    await browse();
    const raw = await getAnalytics(owner.id, ws.id, query, today);
    expect(raw).toMatchObject(expected);

    await rollUpAnalytics(today);
    const stored = await inWs((tx) => tx.select().from(analyticsDaily).where(and(eq(analyticsDaily.workspaceId, ws.id), eq(analyticsDaily.metric, "views"), eq(analyticsDaily.dimension, "all"))));
    // Today is not over, so it is not stored yet.
    expect(stored.map(({ day, events: total, visitors }) => [day, total, visitors]).sort()).toEqual([["2026-03-01", 1, 1], ["2026-03-02", 5, 3], ["2026-03-03", 1, 1]]);
    expect(await getAnalytics(owner.id, ws.id, query, today)).toEqual(raw);

    // Running it again, or twice at once, changes nothing.
    await Promise.all([rollUpAnalytics(today), rollUpAnalytics(today)]);
    await rollUpAnalytics(on("2026-03-05"));
    expect(await getAnalytics(owner.id, ws.id, query, today)).toEqual(raw);
    expect(await getUpdateStats(owner.id, ws.id, live.id, on("2026-03-05"))).toMatchObject({ views: 4, visitors: 3, widgetClicks: 1 });
  });

  it("deletes single events after 13 months and keeps the totals", async () => {
    await browse();
    await rollUpAnalytics(on("2027-03-20"));
    expect(await events()).toHaveLength(12);
    await rollUpAnalytics(on("2027-04-04"));
    expect((await events()).every((event) => event.occurredAt >= new Date("2026-03-04T00:00:00Z"))).toBe(true);
    expect(await getAnalytics(owner.id, ws.id, query, on("2027-04-04"))).toMatchObject({ totals: expected.totals, daily: expected.daily });
  });

  it("has nothing to show for a new workspace, and ignores a bad period", async () => {
    const fresh = await getAnalytics(owner.id, ws.id, { range: "nonsense", from: "2026-13-99", to: "x" }, today);
    expect(fresh).toMatchObject({ empty: true, range: "30d", totals: { views: 0 }, updates: [] });
    expect(fresh.daily).toHaveLength(30);
    expect((await getAnalytics(owner.id, ws.id, { from: "1990-01-01", to: "2026-03-04" }, today)).range).toBe("30d");
  });

  it("belongs to the workspace's members", async () => {
    await expect(getAnalytics((await createUser("Oscar Outsider")).id, ws.id, {})).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("subscriptions and email", () => {
  it("counts joining and leaving once, without saying who", async () => {
    await saveEmailSettings(owner.id, ws.id, { senderName: "Acme", replyTo: "hi@acme.test", postalAddress: "1 Main Street", emailOnPublish: true, tracking: false, privacyPolicyUrl: "" });
    const [reader] = await inWs((tx) => tx.insert(subscribers).values({ workspaceId: ws.id, email: "reader@example.test" }).returning());
    const confirm = signEmailToken({ k: "confirm", w: ws.id, s: reader.id, t: Date.now(), from: "widget" });
    const manage = signEmailToken({ k: "manage", w: ws.id, s: reader.id });
    await confirmSubscription(ws.id, confirm, ADDRESS);
    await confirmSubscription(ws.id, confirm, ADDRESS);
    await unsubscribe(ws.id, manage);
    await unsubscribe(ws.id, manage);
    const stored = await events();
    expect(stored.map((event) => event.type)).toEqual(["subscribe", "unsubscribe"]);
    expect(stored[0]).toMatchObject({ visitor: null, props: { source: "widget" } });
    expect(JSON.stringify(stored)).not.toContain(reader.id);
  });

  it("counts deliveries once, and opens only for readers who agreed", async () => {
    const productId = (await getUpdate(owner.id, ws.id, live.id))!.productId;
    const [send] = await inWs((tx) => tx.insert(emailSends).values({ workspaceId: ws.id, updateId: live.id, productId, revisionId: crypto.randomUUID(), senderName: "Acme", replyTo: "hi@acme.test", postalAddress: "1 Main Street", tracking: true }).returning());
    const people = await inWs((tx) => tx.insert(emailRecipients).values([true, false].map((tracked) => ({ workspaceId: ws.id, sendId: send.id, status: "sending" as const, tracked }))).returning());
    const ctx = { workspaceId: ws.id };
    await markSent(ctx, people.map(({ id }) => id), ["a", "b"], new Date());
    await markSent(ctx, people.map(({ id }) => id), ["a", "b"], new Date());
    for (const { id } of people) for (const kind of ["delivered", "opened", "opened", "clicked"] as const) await recordDeliveryEvent(ctx, { recipientId: id }, kind, new Date());
    expect((await getAnalytics(owner.id, ws.id, {})).totals).toMatchObject({ emailSent: 2, emailDelivered: 2, emailTracked: 1, emailOpened: 1, emailClicked: 1 });
    expect(await getUpdateStats(owner.id, ws.id, live.id)).toMatchObject({ emailSent: 2, emailTracked: 1, emailOpened: 1 });
  });
});
