import "server-only";
import { applyStatusChange, purgeTrashed, selectDueScheduled, selectScheduledState } from "@/server/db/queries/updates";
import { selectAllWorkspaceIds } from "@/server/db/queries/workspaces";

export const TRASH_RETENTION_DAYS = 30;

export type ScheduledJob = { workspaceId: string; updateId: string; scheduledFor: string };
export type ScheduledOutcome = "published" | "not_scheduled" | "rescheduled" | "not_due";

/**
 * Publishes one scheduled update. Re-reads the row at run time and publishes only if it is still
 * scheduled for exactly the time this job was created for, so a later reschedule or cancel wins.
 * Running it twice is harmless: the second run finds the update already published. A late run
 * (the runner was down) still publishes.
 */
export async function publishScheduled(job: ScheduledJob, now: Date): Promise<ScheduledOutcome> {
  const ctx = { workspaceId: job.workspaceId };
  const state = await selectScheduledState(ctx, job.updateId);
  if (!state || state.deletedAt || state.status !== "scheduled" || !state.scheduledFor) return "not_scheduled";
  if (state.scheduledFor.getTime() !== new Date(job.scheduledFor).getTime()) return "rescheduled";
  if (state.scheduledFor.getTime() > now.getTime()) return "not_due";
  const row = await applyStatusChange(ctx, null, job.updateId, { transition: "publish", from: "scheduled", to: "published" });
  return row ? "published" : "not_scheduled";
}

/**
 * Catch-up sweep: publishes every scheduled update that is due, in every workspace. Covers events
 * that were never delivered or ran while the app was down. Returns the workspaces whose site changed.
 */
export async function publishDueUpdates(now: Date) {
  const changed = new Set<string>();
  for (const workspaceId of await selectAllWorkspaceIds()) {
    for (const due of await selectDueScheduled({ workspaceId }, now)) {
      if (!due.scheduledFor) continue;
      const outcome = await publishScheduled({ workspaceId, updateId: due.id, scheduledFor: due.scheduledFor.toISOString() }, now);
      if (outcome === "published") changed.add(workspaceId);
    }
  }
  return [...changed];
}

/** Permanently deletes updates that have been in the trash longer than the retention period. */
export async function purgeTrash(now: Date) {
  const before = new Date(now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let purged = 0;
  for (const workspaceId of await selectAllWorkspaceIds()) purged += await purgeTrashed({ workspaceId }, before);
  return purged;
}
