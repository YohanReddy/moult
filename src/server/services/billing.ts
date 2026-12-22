import "server-only";
import { APIError } from "dodopayments";
import { z } from "zod";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { dodo } from "@/server/billing/dodo";
import { GRACE_DAYS, plans } from "@/server/billing/plans";
import {
  applyBillingEvent,
  claimLapsed,
  selectOwner,
  selectPlan,
  selectSubscriptionRow,
  selectUsage,
} from "@/server/db/queries/billing";
import { billingEnabled } from "@/server/db/queries/plan";
import { sendEmail } from "@/server/email";
import { AppError } from "@/server/errors";
import { authorize } from "./workspaces";

/*
 * Billing (D53). Dodo Payments is the merchant of record: it takes the money, and its signed
 * webhook is the only thing that changes a subscription here. Coming back from checkout changes
 * nothing.
 */

const DAY = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ Billing page (owner only) */

export async function getBilling(userId: string, workspaceId: string) {
  await authorize(userId, workspaceId, "owner");
  const [plan, subscription, usage] = await Promise.all([selectPlan(workspaceId), selectSubscriptionRow(workspaceId), selectUsage(workspaceId)]);
  return { enabled: billingEnabled, testMode: billingEnabled && env.DODO_PAYMENTS_ENVIRONMENT === "test_mode", plan: plans[plan], subscription, usage };
}

async function callDodo<T>(call: (client: ReturnType<typeof dodo>) => Promise<T>): Promise<T> {
  const client = dodo();
  try {
    return await call(client);
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    console.error("[billing] Dodo refused a request", error.status, error.message);
    throw new AppError("conflict", "The payment provider didn’t answer as expected. Nothing was charged. Try again in a minute.");
  }
}

/** Starts a checkout for Pro and returns its address. */
export async function startCheckout(user: { id: string; name: string; email: string }, workspace: { id: string; slug: string }) {
  await authorize(user.id, workspace.id, "owner");
  const current = await selectSubscriptionRow(workspace.id);
  // A second subscription would charge twice. A failed payment is fixed in the portal.
  if (current && ["active", "past_due", "on_hold", "paused"].includes(current.status)) {
    throw new AppError("conflict", "This workspace already has a subscription. Use Manage billing to change it.");
  }
  const page = `${env.APP_URL}/app/${workspace.slug}/settings/billing`;
  const session = await callDodo((client) =>
    client.checkoutSessions.create({
      product_cart: [{ product_id: env.DODO_PAYMENTS_PRODUCT_PRO!, quantity: 1 }],
      customer: current ? { customer_id: current.dodoCustomerId } : { email: user.email, name: user.name },
      // One Dodo customer per workspace, even for one person with several. The portal shows all of a
      // customer's subscriptions, and ownership of a workspace can move to someone else.
      feature_flags: { always_create_new_customer: !current },
      metadata: { workspace_id: workspace.id },
      return_url: `${page}?checkout=done`,
      cancel_url: page,
    }),
  );
  if (!session.checkout_url) throw new Error("Dodo returned no checkout address");
  return session.checkout_url;
}

/** A link to Dodo's customer portal: plan, payment method, invoices, cancelling. */
export async function openPortal(userId: string, workspace: { id: string; slug: string }) {
  await authorize(userId, workspace.id, "owner");
  const current = await selectSubscriptionRow(workspace.id);
  if (!current) throw new AppError("not_found", "This workspace has no subscription yet.");
  const portal = await callDodo((client) => client.customers.customerPortal.create(current.dodoCustomerId, { return_url: `${env.APP_URL}/app/${workspace.slug}/settings/billing` }));
  return portal.link;
}

/* ------------------------------------------------------------------ Webhook */

const subscriptionSchema = z.object({
  subscription_id: z.string().min(1),
  product_id: z.string(),
  status: z.enum(["pending", "active", "past_due", "on_hold", "paused", "cancelled", "failed", "expired"]),
  next_billing_date: z.coerce.date(),
  cancel_at_next_billing_date: z.boolean(),
  customer: z.object({ customer_id: z.string().min(1) }),
  metadata: z.object({ workspace_id: z.uuid().optional().catch(undefined) }).nullish(),
});
type Subscription = z.output<typeof subscriptionSchema>;

const FAILING = ["past_due", "on_hold"];

/**
 * Until when a subscription gives access, in the light of what came before.
 *
 * active: until the period ends when it is set to stop there. Otherwise a grace period past that,
 *   so a late renewal event never takes anything away.
 * past_due, on_hold: a payment failed. Seven days from the first failure, however often it fails.
 * cancelled: until the paid period ends, when that was the arrangement.
 * paused, expired, failed, pending: none.
 */
function accessUntil(event: Subscription, occurredAt: Date, previous: { status: string; accessUntil: Date | null } | null): Date | null {
  const periodEnd = event.next_billing_date;
  if (event.status === "active") return event.cancel_at_next_billing_date ? periodEnd : new Date(periodEnd.getTime() + GRACE_DAYS * DAY);
  if (FAILING.includes(event.status)) {
    if (previous && FAILING.includes(previous.status)) return previous.accessUntil;
    // A first payment that fails has nothing to extend.
    return previous?.accessUntil ? new Date(occurredAt.getTime() + GRACE_DAYS * DAY) : null;
  }
  return event.status === "cancelled" && event.cancel_at_next_billing_date ? periodEnd : null;
}

/** Handles one verified event. Returns the workspace whose site may look different now, if any. */
export async function receiveBillingEvent(eventId: string, payload: { type: string; timestamp: Date; data: unknown }) {
  const { type, timestamp: occurredAt } = payload;
  // Payments, refunds and the rest are logged and need nothing from us.
  const subscription = type.startsWith("subscription.") ? subscriptionSchema.parse(payload.data) : null;
  const outcome = await applyBillingEvent({ id: eventId, type, subscriptionId: subscription?.subscription_id ?? null, occurredAt }, subscription?.metadata?.workspace_id ?? null, (previous) => {
    if (!subscription) throw new Error("Only subscription events change a subscription");
    if (subscription.product_id !== env.DODO_PAYMENTS_PRODUCT_PRO) {
      // Ours, but for a product we do not know: a wrong setting. Failing makes Dodo try again.
      throw new Error(`Subscription ${subscription.subscription_id} is for ${subscription.product_id}, which is not DODO_PAYMENTS_PRODUCT_PRO`);
    }
    return {
      dodoSubscriptionId: subscription.subscription_id,
      dodoCustomerId: subscription.customer.customer_id,
      plan: "pro",
      status: subscription.status,
      currentPeriodEnd: subscription.next_billing_date,
      cancelAtPeriodEnd: subscription.cancel_at_next_billing_date,
      accessUntil: accessUntil(subscription, occurredAt, previous),
      lastEventAt: occurredAt,
    };
  });
  if (outcome.kind !== "applied") return null;
  const { workspaceId, previous, current } = outcome;
  if (outcome.lapsed) await notifyLapsed(workspaceId);
  else if (FAILING.includes(current.status) && !FAILING.includes(previous?.status ?? "") && current.accessUntil) await notifyPaymentFailed(workspaceId, current.accessUntil);
  return outcome.before === outcome.after && !outcome.lapsed ? null : workspaceId;
}

/** Ends plans whose time ran out without an event. Returns the workspaces that changed. */
export async function endLapsedPlans() {
  const lapsed = [...new Set(await claimLapsed())];
  for (const workspaceId of lapsed) await notifyLapsed(workspaceId);
  return lapsed;
}

/* ------------------------------------------------------------------ Telling the owner */

async function notify(workspaceId: string, write: (owner: { workspaceName: string; page: string }) => { subject: string; text: string[] }) {
  const owner = await selectOwner(workspaceId);
  if (!owner) return;
  const { subject, text } = write({ workspaceName: owner.workspaceName, page: `${env.APP_URL}/app/${owner.workspaceSlug}/settings/billing` });
  try {
    await sendEmail({ to: owner.email, subject, text: [`Hi ${owner.name},`, ...text].join("\n\n") });
  } catch (error) {
    // The change itself is saved. A mail problem must not make Dodo send the event again.
    console.error("[billing] could not email the owner", error);
  }
}

const notifyPaymentFailed = (workspaceId: string, until: Date) =>
  notify(workspaceId, ({ workspaceName, page }) => ({
    subject: `Payment for ${workspaceName} failed`,
    text: [`We couldn’t collect the payment for the Pro plan of ${workspaceName}.`, `Everything keeps working until ${formatDate(until, "long")}. Update the payment method before then: ${page}`],
  }));

const notifyLapsed = (workspaceId: string) =>
  notify(workspaceId, ({ workspaceName, page }) => ({
    subject: `${workspaceName} is now on the Free plan`,
    text: [
      `The Pro plan of ${workspaceName} has ended. Nothing was deleted.`,
      "Your changelog stays online at its Moult address. A custom domain, the API, webhooks and GitHub are paused, and products, members and subscribers past the Free limits are read-only or don’t get email.",
      `Everything comes back when you upgrade again: ${page}`,
    ],
  }));
