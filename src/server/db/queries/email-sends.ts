import "server-only";
import { and, count, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { dispatch } from "@/server/jobs/dispatch";
import type { Cursor } from "@/server/cursor";
import type { Transaction } from "../client";
import { emailRecipients, emailSends, products, subscribers, updateRevisions, updates } from "../schema";
import { afterCommit, withWorkspace } from "../tenant";
import { recordEvents } from "./analytics";
import { coveredSubscribers } from "./billing";
import { readEmailSettings } from "./email-settings";
import { readPlan } from "./plan";
import { suppressSubscriber, wantsProduct } from "./subscribers";

type Ctx = { workspaceId: string };

/** The most emails in one provider request (Resend's limit). */
const BATCH_SIZE = 100;
/** How long a runner may hold a batch before another one assumes it died and repeats it. */
const LEASE_MS = 2 * 60_000;
/** The provider forgets idempotency keys after 24 hours. Past this, repeating could send twice. */
const REPEAT_WINDOW_MS = 23 * 60 * 60_000;
/** An update dated longer ago than this is history being filled in, not news. */
const NEWS_WINDOW_MS = 7 * 24 * 60 * 60_000;

/* ------------------------------------------------------------------ Starting a send */

type Publishing = { id: string; productId: string; revisionId: string; releaseDate: string | null; emailSubscribers: boolean | null };

/** Whether publishing this update emails people when nobody chose for it. */
export function emailsByDefault(settings: { emailOnPublish: boolean } | null, releaseDate: string | null, now = new Date()) {
  return Boolean(settings?.emailOnPublish) && !(releaseDate && new Date(releaseDate).getTime() < now.getTime() - NEWS_WINDOW_MS);
}

/**
 * Called in the transaction that publishes an update: writes the send and one row per recipient, so
 * the list is fixed at that moment and exists exactly when the update is live. There is one send
 * per update for good. Publishing again after unpublishing picks up only a send that was stopped
 * partway, and only for people it had not reached.
 */
export async function enqueueUpdateEmail(tx: Transaction, workspaceId: string, update: Publishing) {
  const settings = await readEmailSettings(tx, workspaceId);
  if (!settings || !(update.emailSubscribers ?? emailsByDefault(settings, update.releaseDate))) return;
  const [product] = await tx.select({ visibility: products.visibility }).from(products).where(and(eq(products.workspaceId, workspaceId), eq(products.id, update.productId)));
  // A hidden product's updates have no public page to link to.
  if (product?.visibility !== "public") return;

  const content = {
    productId: update.productId,
    revisionId: update.revisionId,
    status: "pending" as const,
    tracking: settings.tracking,
    senderName: settings.senderName,
    replyTo: settings.replyTo,
    postalAddress: settings.postalAddress,
    subject: null,
    html: null,
    text: null,
    siteBase: null,
  };
  const [send] = await tx
    .insert(emailSends)
    .values({ workspaceId, updateId: update.id, ...content })
    .onConflictDoUpdate({ target: emailSends.updateId, set: content, setWhere: sql`${emailSends.status} = 'cancelled'` })
    .returning({ id: emailSends.id });
  if (!send) return;

  await tx.execute(sql`
    insert into email_recipients (workspace_id, send_id, subscriber_id)
    select ${workspaceId}::uuid, ${send.id}::uuid, "subscribers"."id" from subscribers
    where "subscribers"."workspace_id" = ${workspaceId} and "subscribers"."status" = 'active' and ${wantsProduct(sql`${update.productId}::uuid`)}
      and ${coveredSubscribers(workspaceId, await readPlan(tx, workspaceId))}
    on conflict do nothing`);
  const [{ total }] = await tx.select({ total: count() }).from(emailRecipients).where(and(eq(emailRecipients.workspaceId, workspaceId), eq(emailRecipients.sendId, send.id)));
  if (!total) {
    // Nobody to email. Leave no trace, so a later publish can still reach people who join.
    await tx.delete(emailSends).where(eq(emailSends.id, send.id));
    return;
  }
  afterCommit(tx, () => dispatch({ name: "email/send-created", data: { workspaceId, sendId: send.id } }));
}

/* ------------------------------------------------------------------ Sending */

export async function selectOpenSendIds(ctx: Ctx) {
  const rows = await withWorkspace(ctx, (tx) =>
    tx
      .select({ id: emailSends.id })
      .from(emailSends)
      .where(and(eq(emailSends.workspaceId, ctx.workspaceId), inArray(emailSends.status, ["pending", "sending"])))
      .orderBy(emailSends.createdAt),
  );
  return rows.map((row) => row.id);
}

/** What the email is made of: the published revision, never the working copy. */
export async function selectSendContent(ctx: Ctx, sendId: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({
        rendered: sql<boolean>`${emailSends.html} is not null`,
        senderName: emailSends.senderName,
        postalAddress: emailSends.postalAddress,
        slug: updates.slug,
        version: updates.version,
        title: updateRevisions.title,
        summary: updateRevisions.summary,
        contentMdx: updateRevisions.contentMdx,
        productName: products.name,
      })
      .from(emailSends)
      .innerJoin(updates, eq(updates.id, emailSends.updateId))
      .innerJoin(updateRevisions, eq(updateRevisions.id, emailSends.revisionId))
      .innerJoin(products, eq(products.id, emailSends.productId))
      .where(and(eq(emailSends.workspaceId, ctx.workspaceId), eq(emailSends.id, sendId)));
    return row ?? null;
  });
}

/** Stores the rendered email. The first writer wins, so two runners always send the same bytes. */
export async function saveRendered(ctx: Ctx, sendId: string, rendered: { subject: string; html: string; text: string; siteBase: string }) {
  await withWorkspace(ctx, (tx) => tx.update(emailSends).set(rendered).where(and(eq(emailSends.workspaceId, ctx.workspaceId), eq(emailSends.id, sendId), isNull(emailSends.html))));
}

export type Batch = {
  id: string;
  send: { subject: string; html: string; text: string; siteBase: string; senderName: string; replyTo: string };
  recipients: { id: string; subscriberId: string; email: string; tracked: boolean }[];
};
export type Claim = { kind: "batch"; batch: Batch } | { kind: "more" } | { kind: "wait" } | { kind: "done" };

/**
 * Takes the next batch to send. A batch whose runner went quiet comes first, with its original id,
 * which is the provider's idempotency key: repeating it cannot send twice. After that, up to 100
 * people not tried yet who are still subscribed. Runners of one send take turns on the send's row.
 */
export async function claimBatch(ctx: Ctx, sendId: string, now: Date): Promise<Claim> {
  return withWorkspace(ctx, async (tx) => {
    const { workspaceId } = ctx;
    const [send] = await tx.select().from(emailSends).where(and(eq(emailSends.workspaceId, workspaceId), eq(emailSends.id, sendId))).for("update");
    if (!send || (send.status !== "pending" && send.status !== "sending")) return { kind: "done" };
    const { subject, html, text, siteBase, senderName, replyTo } = send;
    if (subject === null || html === null || text === null || siteBase === null) throw new Error("Render the email before sending it");

    // Taken down while sending: stop. People already reached keep what they got.
    const [update] = await tx.select({ status: updates.status, deletedAt: updates.deletedAt }).from(updates).where(and(eq(updates.workspaceId, workspaceId), eq(updates.id, send.updateId)));
    if (update?.status !== "published" || update.deletedAt) {
      await tx.update(emailSends).set({ status: "cancelled" }).where(eq(emailSends.id, sendId));
      return { kind: "done" };
    }

    const mine = and(eq(emailRecipients.workspaceId, workspaceId), eq(emailRecipients.sendId, sendId));
    const [open] = await tx
      .select({ batchId: emailRecipients.batchId, startedAt: emailRecipients.batchStartedAt })
      .from(emailRecipients)
      .where(and(mine, eq(emailRecipients.status, "sending"), lt(emailRecipients.claimedAt, new Date(now.getTime() - LEASE_MS))))
      .orderBy(emailRecipients.batchStartedAt)
      .limit(1);

    let batchId: string;
    if (open?.batchId && open.startedAt) {
      if (open.startedAt.getTime() < now.getTime() - REPEAT_WINDOW_MS) {
        await tx
          .update(emailRecipients)
          .set({ status: "failed", error: "Moult could not tell whether this was sent, so it did not try again." })
          .where(and(mine, eq(emailRecipients.batchId, open.batchId), eq(emailRecipients.status, "sending")));
        return { kind: "more" };
      }
      batchId = open.batchId;
      await tx.update(emailRecipients).set({ claimedAt: now }).where(and(mine, eq(emailRecipients.batchId, batchId), eq(emailRecipients.status, "sending")));
    } else {
      const next = await tx.select({ id: emailRecipients.id }).from(emailRecipients).where(and(mine, eq(emailRecipients.status, "pending"))).orderBy(emailRecipients.id).limit(BATCH_SIZE);
      if (!next.length) {
        const [{ total }] = await tx.select({ total: count() }).from(emailRecipients).where(and(mine, eq(emailRecipients.status, "sending")));
        if (total) return { kind: "wait" };
        await tx.update(emailSends).set({ status: "sent", completedAt: now }).where(eq(emailSends.id, sendId));
        return { kind: "done" };
      }
      batchId = crypto.randomUUID();
      await tx
        .update(emailRecipients)
        .set({ status: "sending", batchId, batchStartedAt: now, claimedAt: now })
        .where(and(mine, inArray(emailRecipients.id, next.map((row) => row.id))));
    }
    if (send.status === "pending") await tx.update(emailSends).set({ status: "sending" }).where(eq(emailSends.id, sendId));

    // People who left, or stopped following this product, since the list was made.
    await tx.execute(sql`
      update email_recipients r set status = 'skipped'
      where r.workspace_id = ${workspaceId} and r.batch_id = ${batchId} and r.status = 'sending' and not exists (
        select 1 from subscribers where "subscribers"."id" = r.subscriber_id and "subscribers"."status" = 'active' and ${wantsProduct(sql`${send.productId}::uuid`)})`);
    const recipients = await tx
      .select({ id: emailRecipients.id, subscriberId: subscribers.id, email: subscribers.email, tracked: sql<boolean>`${send.tracking} and ${subscribers.trackingConsent}` })
      .from(emailRecipients)
      .innerJoin(subscribers, eq(subscribers.id, emailRecipients.subscriberId))
      .where(and(mine, eq(emailRecipients.batchId, batchId), eq(emailRecipients.status, "sending")))
      .orderBy(emailRecipients.id);
    if (!recipients.length) return { kind: "more" };
    const tracked = recipients.filter((row) => row.tracked).map((row) => row.id);
    if (tracked.length) await tx.update(emailRecipients).set({ tracked: true }).where(inArray(emailRecipients.id, tracked));
    return { kind: "batch", batch: { id: batchId, send: { subject, html, text, siteBase, senderName, replyTo }, recipients } };
  });
}

/** Records that the provider took these emails. `providerIds` line up with `ids` when known. */
export async function markSent(ctx: Ctx, ids: string[], providerIds: string[], now: Date) {
  await withWorkspace(ctx, async (tx) => {
    const values = sql.join(
      ids.map((id, index) => sql`(${id}::uuid, ${providerIds[index] ?? null}::text)`),
      sql`, `,
    );
    await tx.execute(sql`
      with sent as (
        update email_recipients r set status = 'sent', provider_id = v.provider_id, sent_at = ${now.toISOString()}::timestamptz
        from (values ${values}) as v(id, provider_id)
        where r.workspace_id = ${ctx.workspaceId} and r.id = v.id and r.status = 'sending'
        returning r.send_id, r.tracked
      )
      insert into analytics_events (workspace_id, type, update_id, product_id, props)
      select ${ctx.workspaceId}::uuid, 'email_sent', s.update_id, s.product_id, jsonb_build_object('tracked', sent.tracked)
      from sent join email_sends s on s.id = sent.send_id and s.workspace_id = ${ctx.workspaceId}`);
  });
}

export async function markFailed(ctx: Ctx, id: string, error: string) {
  await withWorkspace(ctx, (tx) =>
    tx.update(emailRecipients).set({ status: "failed", error: error.slice(0, 500) }).where(and(eq(emailRecipients.workspaceId, ctx.workspaceId), eq(emailRecipients.id, id), eq(emailRecipients.status, "sending"))),
  );
}

/** Puts a batch back in the queue. Only when the provider certainly sent none of it. */
export async function returnBatch(ctx: Ctx, batchId: string) {
  await withWorkspace(ctx, (tx) =>
    tx
      .update(emailRecipients)
      .set({ status: "pending", batchId: null, batchStartedAt: null, claimedAt: null })
      .where(and(eq(emailRecipients.workspaceId, ctx.workspaceId), eq(emailRecipients.batchId, batchId), eq(emailRecipients.status, "sending"))),
  );
}

/**
 * Turns a batch the provider refused into batches of one, so one bad address does not hold up the
 * rest. Each keeps its own id, and so its own idempotency key, from here on. The claim is written
 * as run out, so the next turn takes them.
 */
export async function splitBatch(ctx: Ctx, batchId: string) {
  await withWorkspace(ctx, (tx) =>
    tx
      .update(emailRecipients)
      .set({ batchId: sql`gen_random_uuid()`, claimedAt: new Date(0) })
      .where(and(eq(emailRecipients.workspaceId, ctx.workspaceId), eq(emailRecipients.batchId, batchId), eq(emailRecipients.status, "sending"))),
  );
}

/* ------------------------------------------------------------------ Delivery events */

export type DeliveryEvent = "delivered" | "bounced" | "complained" | "opened" | "clicked" | "failed";
const EVENT_COLUMN = { delivered: "deliveredAt", bounced: "bouncedAt", complained: "complainedAt", opened: "openedAt", clicked: "clickedAt" } as const;

/**
 * Applies one event from the provider. Keeps the first time of each kind, so a repeated or late
 * event changes nothing. Opens and clicks are kept only for people who agreed to them.
 */
export async function recordDeliveryEvent(ctx: Ctx, target: { recipientId?: string; subscriberId?: string }, event: DeliveryEvent, at: Date, detail?: string) {
  await withWorkspace(ctx, async (tx) => {
    let subscriberId: string | null | undefined = target.subscriberId;
    if (target.recipientId) {
      const mine = and(eq(emailRecipients.workspaceId, ctx.workspaceId), eq(emailRecipients.id, target.recipientId));
      const [row] = await tx.select({ subscriberId: emailRecipients.subscriberId, tracked: emailRecipients.tracked }).from(emailRecipients).where(mine).for("update");
      if (!row) return;
      subscriberId = row.subscriberId;
      if (event === "failed") {
        await tx.update(emailRecipients).set({ status: "failed", error: detail?.slice(0, 500) }).where(mine);
      } else if (row.tracked || (event !== "opened" && event !== "clicked")) {
        const column = EVENT_COLUMN[event];
        const [first] = await tx
          .update(emailRecipients)
          .set({ [column]: at, ...(event === "bounced" && detail ? { error: detail.slice(0, 500) } : {}) })
          .where(and(mine, isNull(emailRecipients[column])))
          .returning({ sendId: emailRecipients.sendId });
        if (first) {
          const [send] = await tx.select({ updateId: emailSends.updateId, productId: emailSends.productId }).from(emailSends).where(and(eq(emailSends.workspaceId, ctx.workspaceId), eq(emailSends.id, first.sendId)));
          // Counted when we hear of it, not at the provider's time, so a finished day never changes.
          await recordEvents(tx, ctx.workspaceId, [{ type: `email_${event}`, ...send }]);
        }
      }
    }
    if (subscriberId && (event === "bounced" || event === "complained")) await suppressSubscriber(tx, ctx.workspaceId, subscriberId, event);
  });
}

/* ------------------------------------------------------------------ Stats */

const total = (condition: ReturnType<typeof sql>) => sql<number>`(count(*) filter (where ${condition}))::int`;

export async function selectSends(ctx: Ctx, opts: { updateId?: string; cursor?: Cursor; limit: number }) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: emailSends.id,
        updateId: emailSends.updateId,
        title: updates.title,
        status: emailSends.status,
        tracking: emailSends.tracking,
        createdAt: emailSends.createdAt,
        completedAt: emailSends.completedAt,
        value: sql<string>`(${emailSends.createdAt})::text`,
        waiting: total(sql`${emailRecipients.status} in ('pending', 'sending')`),
        sent: total(sql`${emailRecipients.status} = 'sent'`),
        failed: total(sql`${emailRecipients.status} = 'failed'`),
        delivered: total(sql`${emailRecipients.deliveredAt} is not null`),
        bounced: total(sql`${emailRecipients.bouncedAt} is not null`),
        complained: total(sql`${emailRecipients.complainedAt} is not null`),
        tracked: total(sql`${emailRecipients.tracked} and ${emailRecipients.status} = 'sent'`),
        opened: total(sql`${emailRecipients.openedAt} is not null`),
        clicked: total(sql`${emailRecipients.clickedAt} is not null`),
      })
      .from(emailSends)
      .innerJoin(updates, eq(updates.id, emailSends.updateId))
      .leftJoin(emailRecipients, eq(emailRecipients.sendId, emailSends.id))
      .where(
        and(
          eq(emailSends.workspaceId, ctx.workspaceId),
          opts.updateId ? eq(emailSends.updateId, opts.updateId) : undefined,
          opts.cursor ? sql`(${emailSends.createdAt}, ${emailSends.id}) < (${opts.cursor.value}::timestamptz, ${opts.cursor.id}::uuid)` : undefined,
        ),
      )
      .groupBy(emailSends.id, updates.title)
      .orderBy(desc(emailSends.createdAt), desc(emailSends.id))
      .limit(opts.limit + 1);
    const items = rows.slice(0, opts.limit);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > opts.limit && last ? { value: last.value, id: last.id } : null };
  });
}

/** How many people publishing an update in this product would email right now. */
export async function countAudience(ctx: Ctx, productId: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({ total: count() })
      .from(subscribers)
      .where(and(eq(subscribers.workspaceId, ctx.workspaceId), eq(subscribers.status, "active"), wantsProduct(sql`${productId}::uuid`), coveredSubscribers(ctx.workspaceId, await readPlan(tx, ctx.workspaceId))));
    return row.total;
  });
}
