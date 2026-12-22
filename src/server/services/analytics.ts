import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { SEARCH_MAX_LENGTH, searchTerms } from "@/lib/site-search";
import type { Actor } from "@/server/actor";
import {
  deleteEventsBefore,
  deleteSaltsBefore,
  hasAnalytics,
  insertEvent,
  readSalt,
  rollUpWorkspace,
  selectAnalytics,
  selectTotals,
  selectUpdateTotals,
  type Period,
} from "@/server/db/queries/analytics";
import { publicCollectionExists, selectPublicUpdateRef } from "@/server/db/queries/site";
import { selectAllWorkspaceIds } from "@/server/db/queries/workspaces";
import { searchSite } from "./site";
import { countSubscribers } from "@/server/db/queries/subscribers";
import { authorizeAction } from "./workspaces";

const DAY_MS = 86_400_000;
const dayOf = (time: Date) => time.toISOString().slice(0, 10);
const addDays = (day: string, days: number) => dayOf(new Date(Date.parse(day) + days * DAY_MS));

/* ------------------------------------------------------------------ Collecting */

/** What a page may report. The server decides what it was and whether it counts. */
const visitSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("page_view"), path: z.string().startsWith("/").max(500), referrer: z.string().max(2000).optional() }),
  z.object({ type: z.literal("search"), query: z.string().trim().min(1).max(SEARCH_MAX_LENGTH) }),
  z.object({ type: z.literal("widget_open") }),
  z.object({ type: z.literal("widget_click"), update: z.uuid() }),
]);

export type VisitSource = { address: string; userAgent: string; country: string | null; siteHosts: string[] };

const BOTS =
  /(?<!cu)bot(?:\b|_)|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|whatsapp|embedly|scrap|fetch|curl|wget|httpie|python|java\/|go-http|okhttp|axios|node|libwww|ruby|perl|php|gptbot|claude|anthropic|perplexity|bytespider|archive|feed|rss/i;

/** Known crawlers, tools and previews, and anything that does not say what it is. */
export const isBot = (userAgent: string) => !/^(mozilla|opera)\//i.test(userAgent) || BOTS.test(userAgent);

function deviceOf(userAgent: string) {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(userAgent)) return "tablet" as const;
  return /mobi|iphone|ipod|android/i.test(userAgent) ? ("mobile" as const) : ("desktop" as const);
}

let salt: { day: string; value: string } | null = null;

/**
 * Tells one visitor from another within a day and a workspace, and nothing more. The salt is random,
 * new every day and deleted after it, so the hash cannot be traced back or followed to the next day.
 */
async function visitorHash(workspaceId: string, { address, userAgent }: VisitSource, now: Date) {
  const day = dayOf(now);
  if (salt?.day !== day) salt = { day, value: await readSalt(day, randomBytes(32).toString("base64url")) };
  return createHmac("sha256", salt.value).update(`${workspaceId}\n${address}\n${userAgent}`).digest("base64url").slice(0, 22);
}

/** The site a visitor came from, without the page. Nothing for the changelog's own pages. */
function referrerHost(referrer: string | undefined, siteHosts: string[]) {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return /^https?:$/.test(url.protocol) && host && host.length <= 253 && !siteHosts.includes(url.hostname.toLowerCase()) ? host : null;
  } catch {
    return null;
  }
}

/** Finds the page behind a path. Null for anything that is not published, so it is not counted. */
async function resolvePage(workspaceId: string, path: string) {
  if (path === "/" || path === "/subscribe") return { type: "page_view" as const };
  let segments: string[];
  try {
    segments = path.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (segments.length === 2 && segments[0] === "collections") return (await publicCollectionExists(workspaceId, segments[1])) ? { type: "page_view" as const } : null;
  const update = segments.length === 1 ? await selectPublicUpdateRef(workspaceId, { slug: segments[0] }) : null;
  return update && { type: "update_view" as const, updateId: update.id, productId: update.productId };
}

/** Records one visit report. Returns whether it counted. */
export async function recordVisit(workspaceId: string, report: unknown, source: VisitSource, now = new Date()) {
  if (isBot(source.userAgent)) return false;
  const parsed = visitSchema.safeParse(report);
  if (!parsed.success) return false;
  const visit = parsed.data;
  const who = async () => ({
    visitor: await visitorHash(workspaceId, source, now),
    country: source.country && /^[A-Z]{2}$/.test(source.country) ? source.country : null,
    device: deviceOf(source.userAgent),
    occurredAt: now,
  });
  switch (visit.type) {
    case "page_view": {
      const page = await resolvePage(workspaceId, visit.path);
      if (!page) return false;
      await insertEvent({ workspaceId }, { ...page, path: visit.path, referrerHost: referrerHost(visit.referrer, source.siteHosts), ...(await who()) });
      return true;
    }
    case "search": {
      const query = visit.query.toLowerCase().replace(/\s+/g, " ");
      // People paste addresses into search boxes. Those are not ours to keep.
      if (!searchTerms(query).length || query.includes("@")) return false;
      const { results } = await searchSite(workspaceId, query);
      await insertEvent({ workspaceId }, { type: "search", props: { query, results: results.length }, ...(await who()) });
      return true;
    }
    case "widget_open":
      await insertEvent({ workspaceId }, { type: "widget_open", ...(await who()) });
      return true;
    case "widget_click": {
      const update = await selectPublicUpdateRef(workspaceId, { id: visit.update });
      if (!update) return false;
      await insertEvent({ workspaceId }, { type: "widget_click", updateId: update.id, productId: update.productId, ...(await who()) });
      return true;
    }
  }
}

/* ------------------------------------------------------------------ Upkeep */

const KEEP_MONTHS = 13;

/** Adds up finished days, forgets yesterday's salt, and deletes raw events past their time. */
export async function rollUpAnalytics(now = new Date()) {
  const today = dayOf(now);
  await deleteSaltsBefore(today);
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - KEEP_MONTHS);
  let rolled = 0;
  for (const workspaceId of await selectAllWorkspaceIds()) {
    if (!(await rollUpWorkspace({ workspaceId }, today))) continue;
    await deleteEventsBefore({ workspaceId }, dayOf(cutoff));
    rolled += 1;
  }
  return rolled;
}

/* ------------------------------------------------------------------ Reading */

export const RANGES = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 } as const;
type RangeId = keyof typeof RANGES;

const day = z.iso.date();
const MAX_DAYS = 730;

/** The period asked for in the address bar. Anything malformed falls back to the last 30 days. */
function readPeriod(query: { range?: string; from?: string; to?: string }, today: string): { range: RangeId | "custom"; period: Period; days: number } {
  const from = day.safeParse(query.from);
  const to = day.safeParse(query.to);
  if (from.success && to.success && from.data <= to.data && from.data <= today) {
    const end = to.data > today ? today : to.data;
    const days = Math.round((Date.parse(end) - Date.parse(from.data)) / DAY_MS) + 1;
    if (days <= MAX_DAYS) return { range: "custom", period: { from: from.data, to: end }, days };
  }
  const range = query.range && query.range in RANGES ? (query.range as RangeId) : "30d";
  return { range, period: { from: addDays(today, 1 - RANGES[range]), to: today }, days: RANGES[range] };
}

const TOP = 8;

type Totals = Record<string, { events: number; visitors: number } | undefined>;
const byMetric = (rows: { metric: string; events: number; visitors: number }[]) => {
  const totals: Totals = {};
  for (const { metric, events, visitors } of rows) {
    const sum = (totals[metric] ??= { events: 0, visitors: 0 });
    sum.events += events;
    sum.visitors += visitors;
  }
  return totals;
};

/** The numbers shown as headlines, from totals per metric. */
function headlines(totals: Totals) {
  const events = (metric: string) => totals[metric]?.events ?? 0;
  return {
    views: events("views"),
    visitors: totals.views?.visitors ?? 0,
    searches: events("search"),
    searchesEmpty: events("search_empty"),
    widgetOpens: events("widget_open"),
    widgetClicks: events("widget_click"),
    subscribed: events("subscribe"),
    unsubscribed: events("unsubscribe"),
    emailSent: events("email_sent"),
    emailDelivered: events("email_delivered"),
    emailBounced: events("email_bounced"),
    emailTracked: events("email_tracked"),
    emailOpened: events("email_opened"),
    emailClicked: events("email_clicked"),
  };
}
export type Headlines = ReturnType<typeof headlines>;

export async function getAnalytics(actor: Actor, workspaceId: string, query: { range?: string; from?: string; to?: string }, now = new Date()) {
  await authorizeAction(actor, workspaceId, "analytics.read");
  const { range, period, days } = readPeriod(query, dayOf(now));
  const previous = { from: addDays(period.from, -days), to: addDays(period.from, -1) };
  const ctx = { workspaceId };
  const [any, { series, tops }, before, subscribers] = await Promise.all([hasAnalytics(ctx), selectAnalytics(ctx, period, TOP), selectTotals(ctx, previous), countSubscribers(ctx)]);

  const at = new Map(series.map((row) => [`${row.day} ${row.metric}`, row]));
  const value = (date: string, metric: string, field: "events" | "visitors" = "events") => at.get(`${date} ${metric}`)?.[field] ?? 0;
  const list = (metric: string, dimension: string) =>
    tops.filter((row) => row.metric === metric && row.dimension === dimension).map(({ value: id, label, events, visitors }) => ({ id, label: label ?? id, events, visitors }));
  return {
    empty: !any,
    range,
    period,
    previous,
    totals: headlines(byMetric(series)),
    before: headlines(byMetric(before)),
    activeSubscribers: subscribers.active,
    daily: Array.from({ length: days }, (_, index) => {
      const date = addDays(period.from, index);
      return { day: date, views: value(date, "views"), visitors: value(date, "views", "visitors"), subscribed: value(date, "subscribe"), unsubscribed: value(date, "unsubscribe") };
    }),
    updates: list("views", "update"),
    referrers: list("views", "referrer"),
    categories: list("views", "category"),
    countries: list("views", "country"),
    devices: list("views", "device"),
    searches: list("search", "query"),
    emptySearches: list("search_empty", "query"),
    widgetUpdates: list("widget_click", "update"),
  };
}

export type Analytics = Awaited<ReturnType<typeof getAnalytics>>;

/** All-time numbers for one update. */
export async function getUpdateStats(actor: Actor, workspaceId: string, updateId: string, now = new Date()) {
  await authorizeAction(actor, workspaceId, "analytics.read");
  const { views, visitors, widgetClicks, emailSent, emailDelivered, emailTracked, emailOpened, emailClicked } = headlines(byMetric(await selectUpdateTotals({ workspaceId }, z.uuid().parse(updateId), dayOf(now))));
  return { views, visitors, widgetClicks, emailSent, emailDelivered, emailTracked, emailOpened, emailClicked };
}

export type UpdateStats = Awaited<ReturnType<typeof getUpdateStats>>;
