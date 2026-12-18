/**
 * Wall-clock time in an IANA time zone, converted with Intl only (no dependency). Used to
 * schedule in the workspace's time zone whatever the browser's own zone is.
 */

function parts(instant: Date, timeZone: string) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return values as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

/** Milliseconds to add to UTC to get the wall-clock time in `timeZone` at `instant`. */
function offsetAt(instant: Date, timeZone: string) {
  const p = parts(instant, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The instant at which clocks in `timeZone` read `date` (YYYY-MM-DD) and `time` (HH:MM).
 * Follows the usual rule for DST changes: a time that happens twice resolves to the first one,
 * and a time skipped by a jump resolves to the same distance after the jump.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const DAY = 86_400_000;
  const before = offsetAt(new Date(wall - DAY), timeZone);
  const after = offsetAt(new Date(wall + DAY), timeZone);
  const matches = (instant: number) => offsetAt(new Date(instant), timeZone) + instant === wall;
  const candidates = [...new Set([wall - before, wall - after])].filter(matches).sort((a, b) => a - b);
  return new Date(candidates[0] ?? wall - before);
}

/** The wall-clock date (YYYY-MM-DD) and time (HH:MM) in `timeZone` at `instant`. */
export function utcToZonedParts(instant: Date, timeZone: string) {
  const p = parts(instant, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

export function formatInZone(instant: Date | string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(instant));
}
