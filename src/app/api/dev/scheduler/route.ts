import { revalidateTag } from "next/cache";
import { z } from "zod";
import { env } from "@/lib/env";
import { siteTag } from "@/server/cache-tags";
import { publishDueUpdates } from "@/server/services/scheduler";

/**
 * Development and end-to-end tests only: runs the scheduler's catch-up sweep as if the clock read
 * `now`, so the schedule flow can be tested without waiting or running the job runner. Answers
 * 404 in production.
 */
export async function POST(request: Request) {
  if (env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const body = z.object({ now: z.iso.datetime({ offset: true }) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send { now: ISO datetime }." }, { status: 400 });
  const changed = await publishDueUpdates(new Date(body.data.now));
  for (const workspaceId of changed) revalidateTag(siteTag(workspaceId), { expire: 0 });
  return Response.json({ workspaces: changed.length });
}
