import { count, share } from "@/components/analytics/parts";

export type UpdateStats = { views: number; visitors: number; widgetClicks: number; emailSent: number; emailDelivered: number; emailTracked: number; emailOpened: number; emailClicked: number };

/** How this update did, over its whole life. Hidden until it has been live or something was counted. */
export function StatsPanel({ stats, live }: { stats: UpdateStats; live: boolean }) {
  const any = stats.views || stats.widgetClicks || stats.emailSent;
  if (!live && !any) return null;
  const rows: [string, string][] = [
    ["Views", count(stats.views)],
    ["Visitors", count(stats.visitors)],
    ["Widget clicks", count(stats.widgetClicks)],
    ...(stats.emailSent ? [["Emails delivered", `${count(stats.emailDelivered)} of ${count(stats.emailSent)}`] as [string, string]] : []),
    ...(stats.emailTracked
      ? ([
          ["Opened", `${count(stats.emailOpened)} (${share(stats.emailOpened, stats.emailTracked)})`],
          ["Clicked", `${count(stats.emailClicked)} (${share(stats.emailClicked, stats.emailTracked)})`],
        ] as [string, string][])
      : []),
  ];
  return (
    <section aria-labelledby="update-stats" className="flex flex-col gap-2 border-t pt-4 text-sm">
      <h2 id="update-stats" className="font-medium">
        Results
      </h2>
      {any ? (
        <dl className="flex flex-col gap-1">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-xs text-fg-subtle">No views yet.</p>
      )}
    </section>
  );
}
