import { ChartLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarList, count, share, StatTile } from "@/components/analytics/parts";
import { TimeChart } from "@/components/analytics/time-chart";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { requireWorkspace } from "@/server/auth/session";
import { getAnalytics, type Analytics } from "@/server/services/analytics";

export const metadata: Metadata = { title: "Analytics" };

const RANGE_LABELS = [
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["90d", "90 days"],
  ["12m", "12 months"],
] as const;

const countryName = (code: string) => new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code;
const DEVICES: Record<string, string> = { desktop: "Desktop", mobile: "Phone", tablet: "Tablet" };

function RangePicker({ base, range, period }: { base: string; range: string; period: { from: string; to: string } }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <nav aria-label="Period" className="flex gap-0.5 rounded-md bg-muted p-0.5">
        {RANGE_LABELS.map(([id, label]) => (
          <Link
            key={id}
            href={`${base}?range=${id}`}
            aria-current={range === id ? "true" : undefined}
            className="inline-flex h-7 items-center rounded-sm px-2.5 text-sm font-medium whitespace-nowrap text-fg-muted hover:text-fg aria-[current=true]:bg-surface aria-[current=true]:text-fg aria-[current=true]:ring-1 aria-[current=true]:ring-border"
          >
            {label}
          </Link>
        ))}
      </nav>
      <form action={base} className="flex flex-wrap items-center gap-2 text-sm text-fg-muted" key={`${period.from}${period.to}`}>
        <Input type="date" name="from" aria-label="From" defaultValue={period.from} max={period.to} required className="w-auto" />
        <span aria-hidden>to</span>
        <Input type="date" name="to" aria-label="To" defaultValue={period.to} required className="w-auto" />
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
    </div>
  );
}

function Report({ data, workspace }: { data: Analytics; workspace: string }) {
  const { totals, before } = data;
  const withLinks = (items: Analytics["updates"]) => items.map((item) => ({ ...item, href: `/app/${workspace}/updates/${item.id}` }));
  return (
    <>
      <Card>
        <dl className="grid grid-cols-2 lg:grid-cols-4 lg:divide-x">
          <StatTile label="Views" value={totals.views} before={before.views} />
          <StatTile label="Visitors" value={totals.visitors} before={before.visitors} />
          <StatTile label="New subscribers" value={totals.subscribed} before={before.subscribed} />
          <StatTile label="Widget opens" value={totals.widgetOpens} before={before.widgetOpens} />
        </dl>
      </Card>

      <Card>
        <TimeChart
          title="Views and visitors"
          data={data.daily}
          series={[
            { key: "views", label: "Views", color: "blue" },
            { key: "visitors", label: "Visitors", color: "amber" },
          ]}
        />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <BarList title="Updates" unit="Views" items={withLinks(data.updates)} empty="No update was viewed in this period." />
        <BarList title="Where readers came from" unit="Views" items={data.referrers} empty="No visit in this period came from another site’s link." />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <BarList title="Categories" unit="Views" items={data.categories} empty="No update with a category was viewed." />
        <BarList title="Devices" unit="Views" items={data.devices.map((item) => ({ ...item, label: DEVICES[item.id] ?? item.id }))} empty="No views in this period." />
        <BarList title="Countries" unit="Views" items={data.countries.map((item) => ({ ...item, label: countryName(item.id) }))} empty="No views with a known country." />
      </div>

      <section aria-labelledby="searches" className="flex flex-col gap-4">
        <h2 id="searches" className="text-md font-semibold">
          Searches
        </h2>
        <div className="grid gap-5 lg:grid-cols-2">
          <BarList title="What readers searched for" unit="Searches" items={data.searches} empty="Nobody searched in this period." />
          <BarList title="Searches that found nothing" unit="Searches" items={data.emptySearches} empty={totals.searches ? "Every search found something." : "Nobody searched in this period."} />
        </div>
      </section>

      <section aria-labelledby="subscribers" className="flex flex-col gap-4">
        <h2 id="subscribers" className="text-md font-semibold">
          Subscribers
        </h2>
        <Card>
          <dl className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <StatTile label="Subscribed now" value={data.activeSubscribers} hint="Whatever period is shown" />
            <StatTile label="Joined" value={totals.subscribed} before={before.subscribed} />
            <StatTile label="Unsubscribed" value={totals.unsubscribed} hint={`${count(before.unsubscribed)} in the period before`} />
          </dl>
          {totals.subscribed ? (
            <div className="border-t">
              <TimeChart title="People who joined" data={data.daily} series={[{ key: "subscribed", label: "Joined", color: "blue" }]} />
            </div>
          ) : null}
        </Card>
      </section>

      <section aria-labelledby="email" className="flex flex-col gap-4">
        <h2 id="email" className="text-md font-semibold">
          Email
        </h2>
        <Card>
          <dl className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-5">
            <StatTile label="Sent" value={totals.emailSent} before={before.emailSent} />
            <StatTile label="Delivered" value={totals.emailDelivered} hint={totals.emailSent ? `${share(totals.emailDelivered, totals.emailSent)} of sent` : "Nothing was sent"} />
            <StatTile label="Bounced" value={totals.emailBounced} hint={totals.emailSent ? `${share(totals.emailBounced, totals.emailSent)} of sent` : "Nothing was sent"} />
            <StatTile label="Opened" value={totals.emailOpened} hint={totals.emailTracked ? `${share(totals.emailOpened, totals.emailTracked)} of ${count(totals.emailTracked)} who agreed to this` : "No tracked emails were sent"} />
            <StatTile label="Clicked" value={totals.emailClicked} hint={totals.emailTracked ? `${share(totals.emailClicked, totals.emailTracked)} of ${count(totals.emailTracked)} who agreed to this` : "No tracked emails were sent"} />
          </dl>
        </Card>
      </section>

      <section aria-labelledby="widget" className="flex flex-col gap-4">
        <h2 id="widget" className="text-md font-semibold">
          In-app widget
        </h2>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <dl className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <StatTile label="Opened" value={totals.widgetOpens} before={before.widgetOpens} />
              <StatTile label="Updates clicked" value={totals.widgetClicks} before={before.widgetClicks} />
            </dl>
          </Card>
          <BarList title="Updates clicked in the widget" unit="Clicks" items={withLinks(data.widgetUpdates)} empty="Nobody clicked an update in the widget in this period." />
        </div>
      </section>
    </>
  );
}

export default async function AnalyticsPage({ params, searchParams }: PageProps<"/app/[workspace]/analytics">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/analytics`);
  const raw = await searchParams;
  const read = (key: string) => (typeof raw[key] === "string" ? raw[key] : undefined);
  const data = await getAnalytics(user.id, access.id, { range: read("range"), from: read("from"), to: read("to") });
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Analytics</h1>
        <p className="text-sm text-fg-muted">
          What readers do on your changelog, in your emails and in the widget. Counted without cookies, in UTC days, so a visitor who returns another day counts again.{" "}
          <Link href="/docs/privacy" className="text-accent-text underline underline-offset-2">
            How we count
          </Link>
        </p>
      </div>
      {data.empty ? (
        <Card>
          <EmptyState icon={<ChartLine aria-hidden />} title="No data yet" description="Numbers appear here once people read your changelog, search it, open the widget or subscribe." />
        </Card>
      ) : (
        <>
          <RangePicker base={`/app/${access.slug}/analytics`} range={data.range} period={data.period} />
          <Report data={data} workspace={access.slug} />
        </>
      )}
    </div>
  );
}
