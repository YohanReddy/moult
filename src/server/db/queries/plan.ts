import "server-only";
import { and, eq, gt, sql, type SQL } from "drizzle-orm";
import { env } from "@/lib/env";
import type { PlanId } from "@/server/billing/plans";
import type { Transaction } from "../client";
import { subscriptions } from "../schema";

/** Off only outside production, when no Dodo keys are set. Then every workspace has every feature. */
export const billingEnabled = Boolean(env.DODO_PAYMENTS_API_KEY);

/** Whether a workspace is on Pro right now. The one definition, usable inside any query. */
export const onPro = (workspaceId: SQL) =>
  billingEnabled ? sql<boolean>`exists (select 1 from subscriptions s where s.workspace_id = ${workspaceId} and s.plan = 'pro' and s.access_until > now())` : sql<boolean>`true`;

export async function readPlan(tx: Transaction, workspaceId: string): Promise<PlanId> {
  if (!billingEnabled) return "pro";
  const [row] = await tx
    .select({ plan: subscriptions.plan })
    .from(subscriptions)
    .where(and(eq(subscriptions.workspaceId, workspaceId), gt(subscriptions.accessUntil, sql`now()`)))
    .limit(1);
  return row?.plan ?? "free";
}
