"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { openPortalAction, startCheckoutAction } from "@/app/(app)/app/billing-actions";
import { Button } from "@/components/ui/button";

/** Asks the server for an address at the payment provider and goes there. */
function useLeaveFor(action: () => Promise<{ ok: true; data: string } | { ok: false; error: string }>) {
  const [pending, setPending] = useState(false);
  const go = async () => {
    setPending(true);
    const result = await action();
    if (result.ok) return window.location.assign(result.data);
    setPending(false);
    toast.error(result.error);
  };
  return { pending, go };
}

export function UpgradeButton({ workspaceSlug }: { workspaceSlug: string }) {
  const { pending, go } = useLeaveFor(() => startCheckoutAction(workspaceSlug));
  return (
    <Button variant="primary" loading={pending} onClick={go}>
      Upgrade to Pro
    </Button>
  );
}

export function ManageBillingButton({ workspaceSlug, primary }: { workspaceSlug: string; primary: boolean }) {
  const { pending, go } = useLeaveFor(() => openPortalAction(workspaceSlug));
  return (
    <Button variant={primary ? "primary" : "secondary"} className="self-start" loading={pending} onClick={go}>
      Manage billing
    </Button>
  );
}

const CHECK_EVERY_MS = 2_000;
const GIVE_UP_AFTER = 30;

/**
 * Shown on the way back from checkout. Coming back proves nothing, so it looks at our own record,
 * which the payment provider's signed message updates, until that says Pro.
 */
export function CheckoutReturn({ paid }: { paid: boolean }) {
  const router = useRouter();
  const [checks, setChecks] = useState(0);
  const waiting = !paid && checks < GIVE_UP_AFTER;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      router.refresh();
      setChecks((count) => count + 1);
    }, CHECK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [waiting, checks, router]);

  if (paid) {
    return (
      <p role="status" className="rounded-lg border bg-success-subtle px-4 py-3 text-sm text-success-subtle-fg">
        You’re on Pro. Everything is switched on.
      </p>
    );
  }
  return (
    <p role="status" className="rounded-lg border bg-subtle px-4 py-3 text-sm text-fg-muted">
      {waiting
        ? "Waiting for the payment to be confirmed. This usually takes a few seconds."
        : "No payment has been confirmed yet. If you paid, it can take a few minutes: check again later. If you closed the checkout, nothing was charged."}
    </p>
  );
}
