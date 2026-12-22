import type { Metadata } from "next";
import { Check, CreditCard } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, EmptyState } from "@/components/ui/feedback";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { requireWorkspace } from "@/server/auth/session";
import { GRACE_DAYS, planIncludes, plans } from "@/server/billing/plans";
import { getBilling } from "@/server/services/billing";
import { CheckoutReturn, ManageBillingButton, UpgradeButton } from "./billing-buttons";

export const metadata: Metadata = { title: "Billing" };

type Billing = Awaited<ReturnType<typeof getBilling>>;

/** What the subscription means right now, in one line. Everything comes from our database. */
function describe({ plan, subscription }: Billing): { text: string; tone: "success" | "warning" | "danger" | "neutral"; label: string } {
  if (!subscription || subscription.status === "pending" || (subscription.status === "failed" && plan.id === "free")) return { label: "Active", tone: "neutral", text: "Free, for as long as you like." };
  const end = formatDate(subscription.currentPeriodEnd, "long");
  const until = subscription.accessUntil ? formatDate(subscription.accessUntil, "long") : end;
  if (plan.id === "free") {
    return subscription.status === "on_hold" || subscription.status === "past_due"
      ? { label: "Payment failed", tone: "danger", text: "Pro ended because the payment failed. Update the payment method to bring it back. Nothing was deleted." }
      : { label: "Pro ended", tone: "neutral", text: "Your Pro plan has ended. Nothing was deleted." };
  }
  if (subscription.status === "on_hold" || subscription.status === "past_due") {
    return { label: "Payment failed", tone: "danger", text: `The last payment failed. Pro stays on until ${until}. Update the payment method before then.` };
  }
  if (subscription.cancelAtPeriodEnd || subscription.status === "cancelled") return { label: "Ending", tone: "warning", text: `Cancelled. Pro stays on until ${end}, then this workspace moves to Free.` };
  return { label: "Active", tone: "success", text: `Renews on ${end}.` };
}

function describeUse(used: number, limit: number | null) {
  const count = used.toLocaleString("en-US");
  if (limit === null) return `${count} · no limit`;
  return limit === 0 && !used ? "Not included" : `${count} of ${limit.toLocaleString("en-US")}`;
}

function UsageRow({ label, used, limit, note }: { label: string; used: number; limit: number | null; note?: string }) {
  const over = limit !== null && used > limit;
  return (
    <li className="flex flex-col gap-1.5 px-5 py-3.5">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-fg-muted tabular-nums">
          {describeUse(used, limit)}
        </span>
      </div>
      {limit ? (
        <div role="meter" aria-label={`${label} used`} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-valuetext={`${used} of ${limit}`} className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", over ? "bg-danger" : "bg-accent")} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
        </div>
      ) : null}
      {over ? <p className="text-xs text-danger-text">Over the limit of your plan. {note}</p> : null}
    </li>
  );
}

export default async function BillingPage({ params, searchParams }: PageProps<"/app/[workspace]/settings/billing">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/settings/billing`);
  if (access.role !== "owner") {
    return <EmptyState icon={<CreditCard aria-hidden />} title="Only the owner can see billing" description="The owner of this workspace can change its plan." />;
  }
  const billing = await getBilling(user.id, access.id);
  const { plan, subscription, usage, enabled, testMode } = billing;
  const returned = (await searchParams).checkout === "done";
  const state = describe(billing);
  const { limits } = plan;
  // An open subscription is changed in the portal. Buying a second one would charge twice.
  const open = subscription && ["active", "past_due", "on_hold", "paused"].includes(subscription.status);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-fg-muted">The plan of this workspace and what it uses.</p>
      </div>

      {returned ? <CheckoutReturn paid={plan.id === "pro" && enabled} /> : null}
      {testMode ? <p className="rounded-lg border bg-subtle px-4 py-3 text-sm text-fg-muted">Payments are in test mode. No real card is charged.</p> : null}

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">{plan.name}</h2>
            {enabled ? (
              <Badge tone={state.tone} dot>
                {state.label}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-fg-muted">{enabled ? state.text : "Payments are not set up on this installation, so every feature is on."}</p>
        </div>
        {subscription && enabled ? <ManageBillingButton workspaceSlug={access.slug} primary={state.tone === "danger"} /> : null}
      </Card>

      <section aria-labelledby="usage-title" className="flex flex-col gap-3">
        <h2 id="usage-title" className="text-base font-semibold">
          Usage
        </h2>
        <Card>
          <ul className="flex flex-col divide-y">
            <UsageRow label="Products" used={usage.products} limit={limits.products} note="The extra products are read-only." />
            <UsageRow label="Members" used={usage.members} limit={limits.members} note="Those who joined last can only read." />
            <UsageRow label="Subscribers" used={usage.subscribers} limit={limits.subscribers} note="Those who joined last don’t get email." />
            <UsageRow label="Custom domains" used={usage.domains} limit={limits.domains} note="Your domain is not connected." />
          </ul>
        </Card>
        {usage.invitations ? <p className="text-xs text-fg-subtle">Open invitations also hold a seat: {usage.invitations} right now.</p> : null}
      </section>

      {enabled && plan.id === "free" && !open ? (
        <section aria-labelledby="upgrade-title" className="flex flex-col gap-3">
          <h2 id="upgrade-title" className="text-base font-semibold">
            Upgrade to {plans.pro.name}
          </h2>
          <Card className="flex flex-col gap-5 p-5">
            <p className="text-sm text-fg-muted">
              <span className="text-xl font-semibold text-fg tabular-nums">${plans.pro.monthlyPrice}</span> a month, plus tax where it applies. Cancel any time.
            </p>
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {planIncludes(plans.pro).map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
            <div className="flex flex-col items-start gap-2">
              <UpgradeButton workspaceSlug={access.slug} />
              <p className="text-xs text-fg-subtle">Payment is handled by Dodo Payments, who appear on your statement and invoice. If a payment fails later, you have {GRACE_DAYS} days to fix it.</p>
            </div>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
