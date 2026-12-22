import "server-only";
import { revalidateTag } from "next/cache";
import { siteTag } from "@/server/cache-tags";
import { rollUpAnalytics } from "@/server/services/analytics";
import { endLapsedPlans } from "@/server/services/billing";
import { checkDomain, pollDelay } from "@/server/services/domains";
import { selectDomainsToRecheck } from "@/server/db/queries/domains";
import { publishDueUpdates, publishScheduled, purgeTrash } from "@/server/services/scheduler";
import { attemptDelivery, nextAttempt, purgeDeveloperLogs, sendDueDeliveries } from "@/server/services/webhooks";
import { continueSends, sendNextBatch } from "@/server/services/email-publishing";
import { purgeUnconfirmedSubscribers } from "@/server/services/subscriptions";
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
 * Follows one webhook delivery through its attempts. The database row holds the schedule and is
 * claimed for each attempt, so this and the sweep below can overlap without sending twice (D43).
 */
const deliverWebhook = inngest.createFunction(
  { id: "deliver-webhook", triggers: [{ event: "webhook/created" }] },
  async ({ event, step }) => {
    const { workspaceId, deliveryId } = event.data as { workspaceId: string; deliveryId: string };
    for (let turn = 0; turn < 20; turn++) {
      const due = await step.run(`next-${turn}`, async () => (await nextAttempt(workspaceId, deliveryId))?.toISOString() ?? null);
      if (!due) return "finished";
      await step.sleepUntil(`wait-${turn}`, due);
      await step.run(`attempt-${turn}`, async () => (await attemptDelivery(workspaceId, deliveryId))?.status ?? "not_due");
    }
    return "left-to-sweep";
  },
);

/** Catch-up sweep for deliveries whose own job never arrived or stopped. */
const sweepWebhooks = inngest.createFunction(
  { id: "sweep-webhooks", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => ({ sent: await step.run("send-due", () => sendDueDeliveries()) }),
);

/**
 * Emails a published update to its subscribers, one batch per step. The database holds who is left,
 * so this can stop anywhere, and it, a retry and the sweep below can overlap without sending twice
 * (D49).
 */
const sendUpdateEmail = inngest.createFunction(
  { id: "send-update-email", triggers: [{ event: "email/send-created" }] },
  async ({ event, step }) => {
    const { workspaceId, sendId } = event.data as { workspaceId: string; sendId: string };
    for (let batch = 0; batch < 500; batch++) {
      const progress = await step.run(`batch-${batch}`, () => sendNextBatch(workspaceId, sendId));
      if (progress !== "more") return progress;
    }
    return "left-to-sweep";
  },
);

/** Catch-up sweep for sends whose own job never arrived or stopped partway. */
const continueEmailSends = inngest.createFunction(
  { id: "continue-email-sends", triggers: [{ cron: "*/5 * * * *" }], concurrency: 1 },
  async ({ step }) => step.run("continue", () => continueSends()),
);

const purgeSubscribersDaily = inngest.createFunction({ id: "purge-unconfirmed-subscribers", triggers: [{ cron: "45 3 * * *" }] }, async ({ step }) => {
  await step.run("purge", () => purgeUnconfirmedSubscribers(new Date()));
});

const purgeLogsDaily = inngest.createFunction({ id: "purge-developer-logs", triggers: [{ cron: "30 3 * * *" }] }, async ({ step }) => {
  await step.run("purge", () => purgeDeveloperLogs(new Date()));
});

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

/** Ends plans whose grace period or paid period ran out, and refreshes their sites. */
const endPlans = inngest.createFunction({ id: "end-lapsed-plans", triggers: [{ cron: "*/15 * * * *" }], concurrency: 1 }, async ({ step }) => {
  const changed = await step.run("end", () => endLapsedPlans());
  changed.forEach(invalidateSite);
  return { ended: changed.length };
});

/** Hourly rather than once at midnight, so a missed run is made up for within the hour (D57). */
const rollUp = inngest.createFunction({ id: "roll-up-analytics", triggers: [{ cron: "10 * * * *" }], concurrency: 1 }, async ({ step }) => ({
  workspaces: await step.run("roll-up", () => rollUpAnalytics()),
}));

export const functions = [rollUp, endPlans, publishScheduledUpdate, publishDue, purgeTrashDaily, pollNewDomain, recheckDomains, deliverWebhook, sweepWebhooks, purgeLogsDaily, sendUpdateEmail, continueEmailSends, purgeSubscribersDaily];
