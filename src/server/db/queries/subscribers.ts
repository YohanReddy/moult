import "server-only";
import { and, asc, desc, eq, lt, sql, type SQL } from "drizzle-orm";
import type { Cursor } from "@/server/cursor";
import type { Transaction } from "../client";
import { consentRecords, products, subscribers, subscriptionPreferences } from "../schema";
import { withWorkspace } from "../tenant";
import { recordEvents } from "./analytics";
import { enqueueSubscriberCreated } from "./webhook-outbox";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };
export type SubscriberStatus = (typeof subscribers.$inferSelect)["status"];

/** Null means every product. */
export type ProductChoice = string[] | null;

export type SubscriberFilters = { status?: SubscriberStatus; q?: string; productId?: string };

function matching(workspaceId: string, filters: SubscriberFilters): SQL | undefined {
  return and(
    eq(subscribers.workspaceId, workspaceId),
    filters.status ? eq(subscribers.status, filters.status) : undefined,
    filters.q ? sql`position(lower(${filters.q}) in lower(${subscribers.email})) > 0` : undefined,
    filters.productId ? wantsProduct(sql`${filters.productId}::uuid`) : undefined,
  );
}

/** Whether a subscriber gets updates about a product. The one definition of "matches the update's product". */
export const wantsProduct = (productId: SQL) =>
  sql`("subscribers"."all_products" or exists (select 1 from subscription_preferences sp where sp.subscriber_id = "subscribers"."id" and sp.product_id = ${productId}))`;

const productNames = sql<string[]>`coalesce((select array_agg(p.name order by p.name) from ${subscriptionPreferences} sp join ${products} p on p.id = sp.product_id where sp.subscriber_id = "subscribers"."id"), '{}')`;

export async function selectSubscriberPage(ctx: Ctx, filters: SubscriberFilters & { cursor?: Cursor; limit: number }) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: subscribers.id,
        email: subscribers.email,
        status: subscribers.status,
        allProducts: subscribers.allProducts,
        products: productNames,
        confirmedAt: subscribers.confirmedAt,
        createdAt: subscribers.createdAt,
        value: sql<string>`(${subscribers.createdAt})::text`,
      })
      .from(subscribers)
      .where(
        and(
          matching(ctx.workspaceId, filters),
          filters.cursor ? sql`(${subscribers.createdAt}, ${subscribers.id}) < (${filters.cursor.value}::timestamptz, ${filters.cursor.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(subscribers.createdAt), desc(subscribers.id))
      .limit(filters.limit + 1);
    const items = rows.slice(0, filters.limit);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > filters.limit && last ? { value: last.value, id: last.id } : null };
  });
}

export async function countSubscribers(ctx: Ctx) {
  const rows = await withWorkspace(ctx, (tx) =>
    tx
      .select({ status: subscribers.status, count: sql<number>`count(*)::int` })
      .from(subscribers)
      .where(eq(subscribers.workspaceId, ctx.workspaceId))
      .groupBy(subscribers.status),
  );
  const counts: Record<SubscriberStatus, number> = { pending: 0, active: 0, unsubscribed: 0, bounced: 0, complained: 0 };
  for (const row of rows) counts[row.status] = row.count;
  return counts;
}

/** Everyone matching the filters, with their latest consent, for the CSV export. Records the export. */
export async function selectSubscribersForExport(ctx: Ctx, actorId: string, filters: SubscriberFilters) {
  return withWorkspace(ctx, async (tx) => {
    const latest = tx
      .selectDistinctOn([consentRecords.subscriberId], {
        subscriberId: consentRecords.subscriberId,
        source: consentRecords.source,
        consentVersion: consentRecords.consentVersion,
        consentedAt: sql<Date>`${consentRecords.createdAt}`.mapWith(consentRecords.createdAt).as("consented_at"),
      })
      .from(consentRecords)
      .where(eq(consentRecords.workspaceId, ctx.workspaceId))
      .orderBy(consentRecords.subscriberId, desc(consentRecords.createdAt))
      .as("latest");
    const rows = await tx
      .select({
        email: subscribers.email,
        status: subscribers.status,
        allProducts: subscribers.allProducts,
        products: productNames,
        createdAt: subscribers.createdAt,
        confirmedAt: subscribers.confirmedAt,
        unsubscribedAt: subscribers.unsubscribedAt,
        source: latest.source,
        consentVersion: latest.consentVersion,
        consentedAt: latest.consentedAt,
      })
      .from(subscribers)
      .leftJoin(latest, eq(latest.subscriberId, subscribers.id))
      .where(matching(ctx.workspaceId, filters))
      .orderBy(asc(subscribers.createdAt), asc(subscribers.id));
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "subscriber.exported", targetType: "workspace", targetId: ctx.workspaceId, metadata: { count: rows.length } });
    return rows;
  });
}

/** Erases a subscriber with their preferences and consent records. The audit entry holds no address. */
export async function deleteSubscriber(ctx: Ctx, actorId: string, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .delete(subscribers)
      .where(and(eq(subscribers.workspaceId, ctx.workspaceId), eq(subscribers.id, id)))
      .returning({ id: subscribers.id });
    if (row) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "subscriber.removed", targetType: "subscriber", targetId: id });
    return row ?? null;
  });
}

/* ------------------------------------------------------------------ Subscribe flow */

async function lock(tx: Transaction, workspaceId: string, where: SQL) {
  const [row] = await tx
    .select()
    .from(subscribers)
    .where(and(eq(subscribers.workspaceId, workspaceId), where))
    .for("update");
  return row;
}

async function writeChoice(tx: Transaction, workspaceId: string, subscriberId: string, choice: ProductChoice) {
  await tx.delete(subscriptionPreferences).where(and(eq(subscriptionPreferences.workspaceId, workspaceId), eq(subscriptionPreferences.subscriberId, subscriberId)));
  if (choice?.length) await tx.insert(subscriptionPreferences).values(choice.map((productId) => ({ workspaceId, subscriberId, productId })));
}

/**
 * Records a request to subscribe. Nobody has proven they own the address yet, so this never touches
 * someone who is subscribed, and never revives an address that bounced or complained.
 */
export async function recordSubscribeRequest(ctx: Ctx, email: string, choice: ProductChoice) {
  return withWorkspace(ctx, async (tx) => {
    const { workspaceId } = ctx;
    const [created] = await tx.insert(subscribers).values({ workspaceId, email, allProducts: !choice }).onConflictDoNothing().returning({ id: subscribers.id });
    if (created) {
      await writeChoice(tx, workspaceId, created.id, choice);
      return { id: created.id, status: "pending" as const };
    }
    const row = await lock(tx, workspaceId, sql`lower(${subscribers.email}) = lower(${email})`);
    if (!row) return null;
    if (row.status === "pending" || row.status === "unsubscribed") {
      await tx.update(subscribers).set({ allProducts: !choice, updatedAt: new Date() }).where(eq(subscribers.id, row.id));
      await writeChoice(tx, workspaceId, row.id, choice);
    }
    return { id: row.id, status: row.status };
  });
}

export type Consent = Pick<typeof consentRecords.$inferInsert, "ipHash" | "source" | "consentVersion" | "consentText" | "privacyPolicyUrl" | "privacyPolicyVersion">;
export type ConfirmOutcome = "confirmed" | "already" | "expired" | "gone";

/** Activates a subscription from its confirmation link, and stores the consent in the same transaction. */
export async function confirmSubscriber(ctx: Ctx, id: string, issuedAt: Date, consent: Consent, trackingConsent: boolean): Promise<ConfirmOutcome> {
  return withWorkspace(ctx, async (tx) => {
    const row = await lock(tx, ctx.workspaceId, eq(subscribers.id, id));
    if (!row || row.status === "bounced" || row.status === "complained") return "gone";
    if (row.status === "active") return "already";
    // An old link must not undo a later unsubscribe.
    if (row.unsubscribedAt && row.unsubscribedAt >= issuedAt) return "expired";
    await tx.update(subscribers).set({ status: "active", confirmedAt: new Date(), unsubscribedAt: null, trackingConsent }).where(eq(subscribers.id, id));
    await tx.insert(consentRecords).values({ workspaceId: ctx.workspaceId, subscriberId: id, ...consent });
    await recordEvents(tx, ctx.workspaceId, [{ type: "subscribe", props: { source: consent.source === "widget" ? "widget" : "page" } }]);
    await enqueueSubscriberCreated(tx, ctx.workspaceId, id);
    return "confirmed";
  });
}

export async function selectSubscription(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({
        id: subscribers.id,
        email: subscribers.email,
        status: subscribers.status,
        allProducts: subscribers.allProducts,
        unsubscribedAt: subscribers.unsubscribedAt,
        productIds: sql<string[]>`coalesce((select array_agg(sp.product_id::text) from ${subscriptionPreferences} sp where sp.subscriber_id = "subscribers"."id"), '{}')`,
      })
      .from(subscribers)
      .where(and(eq(subscribers.workspaceId, ctx.workspaceId), eq(subscribers.id, id)));
    return row ?? null;
  });
}

export async function updateSubscriptionProducts(ctx: Ctx, id: string, choice: ProductChoice) {
  return withWorkspace(ctx, async (tx) => {
    const row = await lock(tx, ctx.workspaceId, eq(subscribers.id, id));
    if (row?.status !== "active") return false;
    await tx.update(subscribers).set({ allProducts: !choice }).where(eq(subscribers.id, id));
    await writeChoice(tx, ctx.workspaceId, id, choice);
    return true;
  });
}

export async function unsubscribeSubscriber(ctx: Ctx, id: string) {
  await withWorkspace(ctx, async (tx) => {
    const row = await lock(tx, ctx.workspaceId, eq(subscribers.id, id));
    if (row?.status !== "pending" && row?.status !== "active") return;
    await tx
      .update(subscribers)
      .set({ status: "unsubscribed", unsubscribedAt: new Date() })
      .where(and(eq(subscribers.workspaceId, ctx.workspaceId), eq(subscribers.id, id)));
    if (row.status === "active") await recordEvents(tx, ctx.workspaceId, [{ type: "unsubscribe" }]);
  });
}

/** Stops all email to an address that bounced or complained. A complaint outranks a bounce. */
export async function suppressSubscriber(tx: Transaction, workspaceId: string, id: string, status: "bounced" | "complained") {
  await tx
    .update(subscribers)
    .set({ status })
    .where(and(eq(subscribers.workspaceId, workspaceId), eq(subscribers.id, id), status === "bounced" ? sql`${subscribers.status} <> 'complained'` : undefined));
}

/** Deletes requests nobody confirmed. */
export async function purgeUnconfirmed(ctx: Ctx, before: Date) {
  await withWorkspace(ctx, (tx) =>
    tx.delete(subscribers).where(and(eq(subscribers.workspaceId, ctx.workspaceId), eq(subscribers.status, "pending"), lt(subscribers.updatedAt, before))),
  );
}
