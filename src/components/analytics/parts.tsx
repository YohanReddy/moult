import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/feedback";

export const count = (value: number) => value.toLocaleString("en-US");
/** A share as a whole percentage, or null when there is nothing to divide by. */
export const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : null);

function Change({ now, before }: { now: number; before: number }) {
  if (!before) return <span className="text-xs text-fg-subtle">{now ? "None in the period before" : "Same as the period before"}</span>;
  const change = Math.round(((now - before) / before) * 100);
  if (!change) return <span className="text-xs text-fg-subtle">Same as the period before</span>;
  const Arrow = change > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="flex items-center gap-1 text-xs text-fg-muted">
      <Arrow className={`size-3 ${change > 0 ? "text-success" : "text-danger-text"}`} aria-hidden />
      <span>
        <span className="sr-only">{change > 0 ? "Up " : "Down "}</span>
        {count(Math.abs(change))}% from {count(before)}
      </span>
    </span>
  );
}

export function StatTile({ label, value, before, hint }: { label: string; value: number; before?: number; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 p-5">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="text-2xl font-semibold tracking-tight">{count(value)}</span>
        {hint ? <span className="text-xs text-fg-subtle">{hint}</span> : before === undefined ? null : <Change now={value} before={before} />}
      </dd>
    </div>
  );
}

export type BarItem = { id: string; label: string; events: number; href?: string };

/** The longest bars of one breakdown, with the numbers beside them. */
export function BarList({ title, unit, items, empty }: { title: string; unit: string; items: BarItem[]; empty: string }) {
  const longest = Math.max(1, ...items.map((item) => item.events));
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium">{title}</h3>
        {items.length ? <span className="text-xs text-fg-subtle">{unit}</span> : null}
      </div>
      {items.length ? (
        <ol className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id} className="relative flex items-center justify-between gap-4 rounded-xs px-2 py-1.5 text-sm">
              <span aria-hidden className="absolute inset-y-0 left-0 rounded-r-xs bg-accent-subtle" style={{ width: `${(item.events / longest) * 100}%` }} />
              {item.href ? (
                <Link href={item.href} className="relative min-w-0 truncate hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span className="relative min-w-0 truncate">{item.label}</span>
              )}
              <span className="relative tabular-nums">{count(item.events)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg-subtle">{empty}</p>
      )}
    </Card>
  );
}
