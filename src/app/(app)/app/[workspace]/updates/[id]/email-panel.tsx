"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/field";
import { chooseUpdateEmailAction, sendTestEmailAction } from "../../../email-actions";

export type EmailState = {
  /** The workspace has sender details. */
  ready: boolean;
  /** This update's own choice, or null to follow the workspace setting. */
  choice: boolean | null;
  byDefault: boolean;
  backdated: boolean;
  audience: number;
  send: { status: "pending" | "sending" | "sent" | "cancelled"; sent: number; waiting: number } | null;
};

/** Whether publishing now would send email. A send that was stopped partway picks up where it left off. */
export const willEmail = (email: EmailState) => email.ready && (email.choice ?? email.byDefault) && (!email.send || email.send.status === "cancelled");

const people = (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "subscriber" : "subscribers"}`;

function describe(email: EmailState, live: boolean, on: boolean) {
  const { send } = email;
  if (send?.status === "sent") return `Emailed to ${people(send.sent)}. Publishing again won’t email them a second time.`;
  if (send && send.status !== "cancelled") return `Sending: ${send.sent} sent, ${send.waiting} to go.`;
  if (send) return `Stopped after ${people(send.sent)}, because the update was taken down.`;
  if (live) return "This update was published without an email.";
  if (!on) return email.choice === null && email.backdated ? "Off, because the release date is more than a week ago." : "Publishing won’t send an email.";
  return email.audience ? `Goes to ${people(email.audience)} when this is published.` : "Nobody is subscribed to this product yet.";
}

/** Email for one update: whether it goes out, to how many, and a test to yourself. */
export function EmailPanel({
  workspaceSlug,
  updateId,
  email,
  live,
  canEdit,
  canManageSettings,
  beforeTest,
}: {
  workspaceSlug: string;
  updateId: string;
  email: EmailState;
  live: boolean;
  canEdit: boolean;
  canManageSettings: boolean;
  /** Saves first, so the test shows what is on screen. */
  beforeTest: () => Promise<void>;
}) {
  const [on, setOn] = useState(email.choice ?? email.byDefault);
  const [basis, setBasis] = useState(email);
  const [testing, setTesting] = useState(false);
  // Follow the server when its answer changes, for example after the release date moved.
  if (basis !== email) {
    setBasis(email);
    setOn(email.choice ?? email.byDefault);
  }

  if (!email.ready) {
    return canManageSettings ? (
      <div className="flex flex-col gap-1 border-t pt-4 text-sm">
        <p className="font-medium">Email</p>
        <p className="text-xs text-fg-subtle">
          <Link href={`/app/${workspaceSlug}/settings#email`} className="text-accent-text underline underline-offset-2">
            Add your sender details
          </Link>{" "}
          to email updates to subscribers.
        </p>
      </div>
    ) : null;
  }
  const undecided = !live && (!email.send || email.send.status === "cancelled");
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <div className="flex items-center justify-between gap-3">
        {undecided ? <Label htmlFor="update-email">Email subscribers</Label> : <p className="text-sm font-medium">Email</p>}
        {undecided ? (
          <Switch
            id="update-email"
            checked={on}
            disabled={!canEdit}
            aria-describedby="update-email-hint"
            onCheckedChange={async (next) => {
              setOn(next);
              const result = await chooseUpdateEmailAction(workspaceSlug, updateId, next);
              if (result.ok) return;
              setOn(!next);
              toast.error(result.error);
            }}
          />
        ) : null}
      </div>
      <p id="update-email-hint" className="text-xs text-fg-subtle">
        {describe(email, live, on)}
      </p>
      {canEdit ? (
        <Button
          size="sm"
          className="self-start"
          loading={testing}
          onClick={async () => {
            setTesting(true);
            await beforeTest();
            const result = await sendTestEmailAction(workspaceSlug, updateId);
            setTesting(false);
            if (result.ok) toast.success(`Test sent to ${result.data.to}`);
            else toast.error(result.error);
          }}
        >
          Send test email to me
        </Button>
      ) : null}
    </div>
  );
}
