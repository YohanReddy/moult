import "server-only";
import { revalidateTag } from "next/cache";
import { siteTag } from "@/server/cache-tags";
import { checkDomain, pollDelay } from "@/server/services/domains";
import { selectDomainsToRecheck } from "@/server/db/queries/domains";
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

/**
 * Follows a new domain through ownership and DNS setup: checks quickly at first, then hourly.
 * checkDomain fails the setup after seven days, which ends the loop.
 */
const pollNewDomain = inngest.createFunction(
  { id: "poll-new-domain", triggers: [{ event: "domain/added" }] },
  async ({ event, step }) => {
    const { domainId } = event.data as { workspaceId: string; domainId: string };
    for (let attempt = 0; attempt < 200; attempt++) {
      await step.sleep(`wait-${attempt}`, pollDelay(attempt));
      const outcome = await step.run(`check-${attempt}`, () => checkDomain(domainId));
      if (!outcome) return "removed";
      if (outcome.siteChanged) invalidateSite(outcome.workspaceId);
      if (outcome.status !== "pending_ownership" && outcome.status !== "verifying") return outcome.status;
    }
    return "gave-up";
  },
);

/** Daily: notices live domains that broke or recovered, and finishes setups whose polling stopped. */
const recheckDomains = inngest.createFunction(
  { id: "recheck-domains", triggers: [{ cron: "0 4 * * *" }] },
  async ({ step }) => {
    const ids = await step.run("list", async () => (await selectDomainsToRecheck()).map((row) => row.id));
    for (const id of ids) {
      const outcome = await step.run(`check-${id}`, () => checkDomain(id));
      if (outcome?.siteChanged) invalidateSite(outcome.workspaceId);
    }
    return { checked: ids.length };
  },
);

export const functions = [publishScheduledUpdate, publishDue, purgeTrashDaily, pollNewDomain, recheckDomains];
