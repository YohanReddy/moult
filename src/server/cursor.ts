import { z } from "zod";

/** Opaque page cursors for lists in time order: the time and id of the last row on the previous page. */
export type Cursor = { value: string; id: string };

/** Postgres prints a timestamp as "2026-03-01 09:00:00.123456+00". Anything else never came from us. */
function isTimestamp(value: string) {
  const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d{1,6})?)([+-]\d\d)(:\d\d)?$/.exec(value);
  return Boolean(match && !Number.isNaN(Date.parse(`${match[1]}T${match[2]}${match[3]}${match[4] ?? ":00"}`)));
}

const schema = z.object({ value: z.string().max(60).refine(isTimestamp), id: z.uuid() });

export const encodeCursor = (cursor: Cursor | null) => (cursor ? Buffer.from(JSON.stringify({ value: cursor.value, id: cursor.id })).toString("base64url") : null);

export function decodeCursor(raw: string | undefined): Cursor | undefined {
  if (!raw) return undefined;
  try {
    return schema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8"))).data;
  } catch {
    return undefined;
  }
}
