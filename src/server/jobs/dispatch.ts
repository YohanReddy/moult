import "server-only";
import { env } from "@/lib/env";
import { inngest } from "./client";
import type { JobEvent } from "./events";

/** Events sent while running tests, in order. Tests drive handlers directly instead. */
export const sentInTests: JobEvent[] = [];

/**
 * Sends an event to the job runner. A failed send is logged and not thrown: the database row is
 * already the source of truth, and the scheduler's catch-up sweep publishes anything that is due
 * whether or not its own event arrived (D25).
 */
export async function dispatch(event: JobEvent) {
  if (env.NODE_ENV === "test") {
    sentInTests.push(event);
    return;
  }
  try {
    await inngest.send(event);
  } catch (error) {
    console.error(`[jobs] could not send ${event.name}; the catch-up sweep will handle it`, error);
  }
}
