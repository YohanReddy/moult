"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { acceptInvitationAction } from "../../app/actions";

export function AcceptInvitation({ token, signedInAs }: { token: string; signedInAs: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            const result = await acceptInvitationAction(token);
            if (result && !result.ok) setError(result.error);
          })
        }
      >
        Accept invitation
      </Button>
      {error ? <FieldError role="alert">{error}</FieldError> : null}
      <p className="text-xs text-fg-subtle">Signed in as {signedInAs}.</p>
    </div>
  );
}
