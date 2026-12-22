import "server-only";
import { and, eq, lt, sql, type SQL } from "drizzle-orm";
import { db, type Transaction } from "../client";
import { analyticsEvents, analyticsSalts } from "../schema";
import { withWorkspace, type WorkspaceContext as Ctx } from "../tenant";

type NewEvent = Omit<typeof analyticsEvents.$inferInsert, "id" | "workspaceId">;

/** Records inside the transaction of what happened, so the two cannot disagree. */
export async function recordEvents(tx: Transaction, workspaceId: string, events: NewEvent[]) {
  if (events.length) await tx.insert(analyticsEvents).values(events.map((event) => ({ ...event, workspaceId })));
}

export const insertEvent = (ctx: Ctx, event: NewEvent) => withWorkspace(ctx, (tx) => recordEvents(tx, ctx.workspaceId, [event]));

/** The salt of a day, made by whichever server needs it first. */
export async function readSalt(day: string, fresh: string) {
  await db.insert(analyticsSalts).values({ day, salt: fresh }).onConflictDoNothing();
  const [row] = await db.select({ salt: analyticsSalts.salt }).from(analyticsSalts).where(eq(analyticsSalts.day, day));
  return row.salt;
}

export async function deleteSaltsBefore(day: string) {
  await db.delete(analyticsSalts).where(lt(analyticsSalts.day, day));
}

/* ------------------------------------------------------------------ Adding up */

/** Raw events that match, as rows of analytics_daily. Used by the rollup and by reads of days not yet rolled up. */
const addUp = (workspaceId: string, when: SQL) => sql`
  select e.day, m.metric, m.dimension, m.value, count(*)::int as events, count(distinct e.visitor)::int as visitors
  from (
    select (occurred_at at time zone 'UTC')::date as day, type::text as type, update_id::text as update_id, visitor, referrer_host, country, device,
      props->>'query' as query, (props->>'results')::int as results, props->>'source' as source, (props->>'tracked')::boolean as tracked,
      type in ('page_view', 'update_view') as is_view
    from analytics_events
    where workspace_id = ${workspaceId} and ${when}
  ) e
  cross join lateral (values
    (e.type, 'all', ''),
    (case when e.type <> 'update_view' then e.type end, 'update', e.update_id),
    (case when e.is_view then 'views' end, 'all', ''),
    (case when e.is_view then 'views' end, 'update', e.update_id),
    (case when e.is_view then 'views' end, 'referrer', e.referrer_host),
    (case when e.is_view then 'views' end, 'country', e.country),
    (case when e.is_view then 'views' end, 'device', e.device),
    (case when e.type = 'search' then 'search' end, 'query', e.query),
    (case when e.type = 'search' and e.results = 0 then 'search_empty' end, 'all', ''),
    (case when e.type = 'search' and e.results = 0 then 'search_empty' end, 'query', e.query),
    (case when e.type = 'subscribe' then 'subscribe' end, 'source', e.source),
    (case when e.type = 'email_sent' and e.tracked then 'email_tracked' end, 'all', ''),
    (case when e.type = 'email_sent' and e.tracked then 'email_tracked' end, 'update', e.update_id)
  ) as m(metric, dimension, value)
  where m.metric is not null and m.value is not null
  group by e.day, m.metric, m.dimension, m.value`;

const startOf = (day: SQL | string) => sql`(${day}::date::timestamp at time zone 'UTC')`;

/**
 * Adds up every finished day not yet added up, once. Safe to repeat or overlap. `today` is left
 * alone because it is not over.
 */
export async function rollUpWorkspace(ctx: Ctx, today: string) {
  return withWorkspace(ctx, async (tx) => {
    const id = ctx.workspaceId;
    await tx.execute(sql`insert into analytics_progress (workspace_id, rolled_through) values (${id}, '2000-01-01') on conflict do nothing`);
    const [progress] = await tx.execute<{ next: string; done: boolean }>(
      sql`select (rolled_through + 1)::text as next, rolled_through >= ${today}::date - 1 as done from analytics_progress where workspace_id = ${id} for update`,
    );
    if (progress.done) return false;
    await tx.execute(sql`
      insert into analytics_daily (workspace_id, day, metric, dimension, value, events, visitors)
      select ${id}::uuid, r.* from (${addUp(id, sql`occurred_at >= ${startOf(progress.next)} and occurred_at < ${startOf(today)}`)}) r`);
    await tx.execute(sql`update analytics_progress set rolled_through = ${today}::date - 1 where workspace_id = ${id}`);
    return true;
  });
}

/** Deletes raw events from before a day. Their totals stay. */
export async function deleteEventsBefore(ctx: Ctx, day: string) {
  await withWorkspace(ctx, (tx) => tx.delete(analyticsEvents).where(and(eq(analyticsEvents.workspaceId, ctx.workspaceId), sql`${analyticsEvents.occurredAt} < ${startOf(day)}`)));
}

/* ------------------------------------------------------------------ Reading */

export type Period = { from: string; to: string };

/** Totals per day from both sources, each day from exactly one of them. */
const dailyRows = (workspaceId: string, { from, to }: Period) => sql`
  with progress as (select coalesce((select rolled_through from analytics_progress where workspace_id = ${workspaceId}), '2000-01-01'::date) as through),
  rows as (
    select day, metric, dimension, value, events, visitors from analytics_daily, progress
    where workspace_id = ${workspaceId} and day between ${from}::date and ${to}::date and day <= through
    union all
    ${addUp(workspaceId, sql`occurred_at >= greatest(${startOf(from)}, ${startOf(sql`(select through + 1 from progress)`)}) and occurred_at < ${startOf(sql`(${to}::date + 1)`)}`)}
  )`;

export type SeriesRow = { day: string; metric: string; events: number; visitors: number };
export type TopRow = { metric: string; dimension: string; value: string; label: string | null; events: number; visitors: number };

/** Everything the dashboard shows for a period: a row per day and metric, and the longest bars of each breakdown. */
export async function selectAnalytics(ctx: Ctx, period: Period, top: number) {
  return withWorkspace(ctx, async (tx) => {
    const id = ctx.workspaceId;
    const series = await tx.execute<SeriesRow>(sql`${dailyRows(id, period)} select day::text as day, metric, events, visitors from rows where dimension = 'all' order by day`);
    const tops = await tx.execute<TopRow>(sql`
      ${dailyRows(id, period)},
      labelled as (
        select r.metric, r.dimension, r.value, u.title as label, r.events, r.visitors
        from rows r left join updates u on r.dimension = 'update' and u.workspace_id = ${id} and u.id::text = r.value
        where r.dimension <> 'all' and (r.dimension <> 'update' or (u.id is not null and r.metric in ('views', 'widget_click')))
        union all
        select r.metric, 'category', c.id::text, c.name, r.events, r.visitors
        from rows r join updates u on u.workspace_id = ${id} and u.id::text = r.value join categories c on c.id = u.category_id
        where r.dimension = 'update' and r.metric = 'views'
      ),
      ranked as (
        select metric, dimension, value, max(label) as label, sum(events)::int as events, sum(visitors)::int as visitors,
          row_number() over (partition by metric, dimension order by sum(events) desc, value) as place
        from labelled group by metric, dimension, value
      )
      select metric, dimension, value, label, events, visitors from ranked where place <= ${top} order by metric, dimension, place`);
    return { series: [...series], tops: [...tops] };
  });
}

/** Totals of an earlier period, to compare with. */
export async function selectTotals(ctx: Ctx, period: Period) {
  return withWorkspace(ctx, async (tx) => [
    ...(await tx.execute<Omit<SeriesRow, "day">>(
      sql`${dailyRows(ctx.workspaceId, period)} select metric, sum(events)::int as events, sum(visitors)::int as visitors from rows where dimension = 'all' group by metric`,
    )),
  ]);
}

/** Everything ever counted for one update. */
export async function selectUpdateTotals(ctx: Ctx, updateId: string, today: string) {
  return withWorkspace(ctx, async (tx) => [
    ...(await tx.execute<Omit<SeriesRow, "day">>(
      sql`${dailyRows(ctx.workspaceId, { from: "2000-01-01", to: today })} select metric, sum(events)::int as events, sum(visitors)::int as visitors from rows where dimension = 'update' and value = ${updateId} group by metric`,
    )),
  ]);
}

/** Whether anything was ever counted here, for the empty state. */
export async function hasAnalytics(ctx: Ctx) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.execute<{ any: boolean }>(
      sql`select exists (select 1 from analytics_events where workspace_id = ${ctx.workspaceId}) or exists (select 1 from analytics_daily where workspace_id = ${ctx.workspaceId}) as any`,
    );
    return row.any;
  });
}
