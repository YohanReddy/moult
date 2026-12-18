import "server-only";
import { revalidateTag } from "next/cache";
import { siteTag } from "@/server/cache-tags";
import { publishDueUpdates, publishScheduled, purgeTrash } from "@/server/services/scheduler";
import { inngest } from "./client";

// Scheduled content must appear at once, so stale cache entries are not served (expire: 0).
const invalidateSite = (workspaceId: string) => revalidateTag(siteTag(workspaceId), { expire: 0 });

/** Sleeps until the scheduled time, then publishes if the update is still scheduled for it. */
const publishScheduledUpdate = inngest.createFunction(
  { id: "publish-scheduled-update", triggers: [{ event: "update/scheduled" }] },
  async ({ event, step }) => {
    const data = event.data as { workspaceId: string; updateId: string; scheduledFor: string };
    await step.sleepUntil("wait-until-scheduled", data.scheduledFor);
    const outcome = await step.run("publish", () => publishScheduled(data, new Date()));
    if (outcome === "published") invalidateSite(data.workspaceId);
    return outcome;
  },
);

/** Catch-up sweep for missed or late events. */
const publishDue = inngest.createFunction(
  { id: "publish-due-updates", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const changed = await step.run("publish-due", () => publishDueUpdates(new Date()));
    changed.forEach(invalidateSite);
    return { workspaces: changed.length };
  },
);

const purgeTrashDaily = inngest.createFunction(
  { id: "purge-trash", triggers: [{ cron: "0 3 * * *" }] },
  async ({ step }) => ({ purged: await step.run("purge", () => purgeTrash(new Date())) }),
);

export const functions = [publishScheduledUpdate, publishDue, purgeTrashDaily];
