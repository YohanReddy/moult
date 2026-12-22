import "server-only";
import { and, count, desc, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { plans, type PlanId } from "@/server/billing/plans";
import { db } from "../client";
import { billingEvents, domains, invitations, products, subscribers, subscriptions, users, workspaceMembers, workspaces } from "../schema";
import { withWorkspace } from "../tenant";
import { readPlan } from "./plan";
import { appendAudit } from "./workspaces";

/*
 * What a workspace pays for, and what follows from it. The subscriptions table has no RLS, so
 * every query names the workspace.
 */

export const selectPlan = (workspaceId: string) => db.transaction((tx) => readPlan(tx, workspaceId));

/** The subscription the billing page is about: the one giving access, else the latest. */
export async function selectSubscriptionRow(workspaceId: string) {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, workspaceId))
    .orderBy(sql`${subscriptions.accessUntil} > now() desc nulls last`, desc(subscriptions.lastEventAt))
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------------------------ Usage */

/** Real counts of everything a plan limits. Open invitations hold a seat. */
export async function selectUsage(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [product] = await tx.select({ n: count() }).from(products).where(and(eq(products.workspaceId, workspaceId), isNull(products.archivedAt)));
    const [member] = await tx.select({ n: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
    const [invited] = await tx
      .select({ n: count() })
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, sql`now()`)));
    const [subscriber] = await tx.select({ n: count() }).from(subscribers).where(and(eq(subscribers.workspaceId, workspaceId), eq(subscribers.status, "active")));
    const [domain] = await tx.select({ n: count() }).from(domains).where(eq(domains.workspaceId, workspaceId));
    return { products: product.n, members: member.n, invitations: invited.n, subscribers: subscriber.n, domains: domain.n };
  });
}

export type Usage = Awaited<ReturnType<typeof selectUsage>>;

/** Active products past the plan's limit. The default product always stays, then the oldest ones. */
export async function selectLockedProductIds(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const limit = plans[await readPlan(tx, workspaceId)].limits.products;
    if (limit === null) return [];
    const rows = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), isNull(products.archivedAt)))
      .orderBy(desc(products.isDefault), products.createdAt, products.id)
      .offset(limit);
    return rows.map((row) => row.id);
  });
}

/** Limits a subscribers query to the people the plan covers: those who confirmed first. */
export function coveredSubscribers(workspaceId: string, plan: PlanId) {
  const limit = plans[plan].limits.subscribers;
  return limit === null
    ? sql`true`
    : sql`"subscribers"."id" in (select c.id from subscribers c where c.workspace_id = ${workspaceId} and c.status = 'active' order by c.confirmed_at, c.id limit ${limit})`;
}

/* ------------------------------------------------------------------ Writing (billing webhook only) */

type SubscriptionValues = Omit<typeof subscriptions.$inferInsert, "id" | "workspaceId" | "createdAt" | "updatedAt" | "lapsedAt">;
type Row = typeof subscriptions.$inferSelect;

/** The new values, given the row before the event. */
type SubscriptionChange = (previous: Row | null) => SubscriptionValues;

type BillingOutcome =
  | { kind: "duplicate" | "ignored" | "stale" }
  | { kind: "applied"; workspaceId: string; previous: Row | null; current: Row; before: PlanId; after: PlanId; lapsed: boolean };

/**
 * Applies one webhook event exactly once. The event id and the change are written together, so an
 * event whose handling fails can be sent again. Events of one subscription take turns.
 */
export async function applyBillingEvent(
  event: { id: string; type: string; subscriptionId: string | null; occurredAt: Date },
  workspaceId: string | null,
  change: SubscriptionChange,
): Promise<BillingOutcome> {
  return db.transaction(async (tx) => {
    const log = { type: event.type, dodoSubscriptionId: event.subscriptionId, occurredAt: event.occurredAt };
    const [claimed] = await tx.insert(billingEvents).values({ eventId: event.id, ...log, outcome: "ignored" }).onConflictDoNothing().returning({ id: billingEvents.eventId });
    if (!claimed) return { kind: "duplicate" };
    if (!event.subscriptionId) return { kind: "ignored" };
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${event.subscriptionId}, 0))`);
    const [previous] = await tx.select().from(subscriptions).where(eq(subscriptions.dodoSubscriptionId, event.subscriptionId));

    // Once known, a subscription stays with its workspace, whatever later events say.
    const owner = previous?.workspaceId ?? workspaceId;
    const [workspace] = owner ? await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, owner)) : [];
    if (!workspace) return { kind: "ignored" };
    const finish = (outcome: string) => tx.update(billingEvents).set({ outcome }).where(eq(billingEvents.eventId, event.id));
    if (previous && previous.lastEventAt > event.occurredAt) {
      await finish("stale");
      return { kind: "stale" };
    }
    const values = change(previous ?? null);

    const before = await readPlan(tx, workspace.id);
    const [saved] = await tx
      .insert(subscriptions)
      .values({ ...values, workspaceId: workspace.id })
      .onConflictDoUpdate({ target: subscriptions.dodoSubscriptionId, set: values })
      .returning();
    const after = await readPlan(tx, workspace.id);
    const lapsed = after === "free" && Boolean(previous?.accessUntil) && !previous?.lapsedAt;
    // Dealt with here, so the sweep for plans that end on their own leaves it alone.
    const lapsedAt = after === "free" ? (previous?.lapsedAt ?? new Date()) : null;
    await tx.update(subscriptions).set({ lapsedAt }).where(eq(subscriptions.id, saved.id));

    await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
    const audit = (action: string) => appendAudit(tx, { workspaceId: workspace.id, actorId: null, action, targetType: "subscription", targetId: saved.id, metadata: { status: saved.status } });
    if (before === "free" && after === "pro") await audit("billing.upgraded");
    if (lapsed) await audit("billing.lapsed");
    await finish("applied");
    return { kind: "applied", workspaceId: workspace.id, previous: previous ?? null, current: { ...saved, lapsedAt }, before, after, lapsed };
  });
}

/** Subscriptions whose access ran out with no event to say so. Each is returned once. */
export async function claimLapsed() {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(subscriptions)
      .set({ lapsedAt: new Date() })
      .where(and(isNull(subscriptions.lapsedAt), isNotNull(subscriptions.accessUntil), lte(subscriptions.accessUntil, sql`now()`)))
      .returning({ id: subscriptions.id, workspaceId: subscriptions.workspaceId, status: subscriptions.status });
    const lapsed: string[] = [];
    for (const row of rows) {
      if ((await readPlan(tx, row.workspaceId)) !== "free") continue;
      await tx.execute(sql`select set_config('app.workspace_id', ${row.workspaceId}, true)`);
      await appendAudit(tx, { workspaceId: row.workspaceId, actorId: null, action: "billing.lapsed", targetType: "subscription", targetId: row.id, metadata: { status: row.status } });
      lapsed.push(row.workspaceId);
    }
    return lapsed;
  });
}

export async function selectOwner(workspaceId: string) {
  const [row] = await db
    .select({ name: users.name, email: users.email, workspaceName: workspaces.name, workspaceSlug: workspaces.slug })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, "owner")));
  return row ?? null;
}
