"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";

export type ChartSeries = { key: string; label: string; color: "blue" | "amber" };

const strokes = { blue: "text-palette-blue", amber: "text-palette-amber" } as const;
const dots = { blue: "bg-palette-blue", amber: "bg-palette-amber" } as const;

/** A round step so that four of them cover the highest value. Counts are whole, so steps are too. */
function stepFor(max: number) {
  const rough = Math.max(1, max / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const factor = [1, 2, 2.5, 5, 10].find((candidate) => candidate * power >= rough && Number.isInteger(candidate * power)) ?? 10;
  return factor * power;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const format = (day: string, style: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...style, timeZone: "UTC" }).format(new Date(day));

/**
 * Counts per day as lines on one scale. The pointer or the arrow keys pick a day; the same numbers
 * are in the table below, so nothing depends on seeing or hovering the lines.
 */
export function TimeChart({ title, series, data }: { title: string; series: ChartSeries[]; data: ({ day: string } & Record<string, number | string>)[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const value = (index: number, key: string) => Number(data[index][key]);
  const step = stepFor(Math.max(0, ...data.flatMap((_, index) => series.map(({ key }) => value(index, key)))));
  const top = step * 4;
  const x = (index: number) => (data.length > 1 ? (index / (data.length - 1)) * 100 : 50);
  const y = (count: number) => 100 - (count / top) * 100;
  const path = (key: string) => data.map((_, index) => `${index ? "L" : "M"}${x(index)} ${y(value(index, key))}`).join(" ");
  const describe = (index: number) => `${format(data[index].day, { dateStyle: "medium" })}: ${series.map(({ key, label }) => `${value(index, key).toLocaleString("en-US")} ${label.toLowerCase()}`).join(", ")}`;
  const last = data.length - 1;

  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setPicked(Math.min(last, Math.max(0, Math.round(((event.clientX - box.left) / box.width) * last))));
  };
  const onKey = (event: KeyboardEvent) => {
    const at = picked ?? last;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPicked(Math.min(last, Math.max(0, next)));
  };

  return (
    <figure className="flex flex-col gap-4 p-5">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {series.length > 1 ? (
          <ul className="flex gap-4 text-xs text-fg-muted">
            {series.map(({ key, label, color }) => (
              <li key={key} className="flex items-center gap-1.5">
                <span aria-hidden className={`h-0.5 w-3 rounded-full ${dots[color]}`} />
                {label}
              </li>
            ))}
          </ul>
        ) : null}
      </figcaption>
      <div className="flex gap-3">
        <div aria-hidden className="relative h-52 w-8 shrink-0 text-right text-xs text-fg-subtle tabular-nums">
          {[4, 3, 2, 1, 0].map((line) => (
            <span key={line} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - line * 25}%` }}>
              {compact.format(line * step)}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label={`${title}, by day`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={picked ?? last}
          aria-valuetext={describe(picked ?? last)}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setPicked(null)}
          onFocus={() => setPicked((current) => current ?? last)}
          onBlur={() => setPicked(null)}
          onKeyDown={onKey}
          className="relative h-52 min-w-0 flex-1 touch-pan-y rounded-xs"
        >
          {[0, 25, 50, 75, 100].map((line) => (
            <span key={line} aria-hidden className="absolute inset-x-0 border-t" style={{ top: `${line}%` }} />
          ))}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {series.map(({ key, color }) => (
              <g key={key} className={strokes[color]}>
                {series.length === 1 && data.length > 1 ? <path d={`${path(key)} L100 100 L0 100 Z`} fill="currentColor" opacity="0.1" /> : null}
                <path d={path(key)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </svg>
          {picked !== null && data[picked] ? (
            <div aria-hidden className="pointer-events-none">
              <span className="absolute inset-y-0 border-l border-border-strong" style={{ left: `${x(picked)}%` }} />
              {series.map(({ key, color }) => (
                <span
                  key={key}
                  className={`absolute size-2 -translate-1/2 rounded-full ring-2 ring-surface ${dots[color]}`}
                  style={{ left: `${x(picked)}%`, top: `${y(value(picked, key))}%` }}
                />
              ))}
              <div
                className={`absolute top-0 z-10 flex flex-col gap-1 rounded-md border bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-popover ${x(picked) > 50 ? "-translate-x-full" : ""}`}
                style={{ left: `calc(${x(picked)}% ${x(picked) > 50 ? "-" : "+"} 12px)` }}
              >
                <span className="text-fg-muted">{format(data[picked].day, { dateStyle: "medium" })}</span>
                {series.map(({ key, label, color }) => (
                  <span key={key} className="flex items-center gap-1.5">
                    <span className={`h-0.5 w-3 rounded-full ${dots[color]}`} />
                    <span className="font-semibold">{value(picked, key).toLocaleString("en-US")}</span>
                    <span className="text-fg-muted">{label}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div aria-hidden className="ml-11 flex justify-between text-xs text-fg-subtle">
        {[...new Set([0, Math.floor(last / 2), last])].map((index) => (
          <span key={index}>{format(data[index].day, { month: "short", day: "numeric" })}</span>
        ))}
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-xs text-fg-muted hover:text-fg">Show as a table</summary>
        <div className="mt-3 max-h-72 overflow-auto rounded-md border" tabIndex={0} role="region" aria-label={`${title}, table`}>
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-subtle text-fg-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Day
                </th>
                {series.map(({ key, label }) => (
                  <th key={key} scope="col" className="px-3 py-2 text-right font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((row, index) => (
                <tr key={row.day} className="border-t">
                  <th scope="row" className="px-3 py-1.5 font-normal">
                    {format(row.day, { dateStyle: "medium" })}
                  </th>
                  {series.map(({ key }) => (
                    <td key={key} className="px-3 py-1.5 text-right">
                      {value(index, key).toLocaleString("en-US")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
