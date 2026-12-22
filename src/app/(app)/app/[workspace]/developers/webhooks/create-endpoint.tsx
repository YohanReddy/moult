"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createEndpointAction } from "@/app/(app)/app/developer-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { SecretDialog } from "../secret-dialog";
import { EndpointForm } from "./endpoint-form";

export function CreateEndpoint({ workspaceSlug, full }: { workspaceSlug: string; full: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<{ id: string; secret: string } | null>(null);
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="primary" disabled={full} title={full ? "A workspace can have at most 10 webhooks." : undefined}>
            <Plus aria-hidden /> Add webhook
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-11/12 overflow-y-auto">
          <DialogHeader title="Add a webhook" description="Moult sends a signed POST request to this address for each event you pick." />
          <EndpointForm
            initial={{ url: "", description: "", events: ["update.published"] }}
            submitLabel="Add webhook"
            onSubmit={async (values) => {
              const result = await createEndpointAction(workspaceSlug, values);
              if (!result.ok) return result;
              setOpen(false);
              setCreated(result.data);
              return null;
            }}
          />
        </DialogContent>
      </Dialog>
      <SecretDialog
        title="Copy the signing secret"
        description="Your server uses it to check that requests come from Moult. This is the only time it is shown; you can rotate it later."
        label="Signing secret"
        secret={created?.secret ?? null}
        onClose={() => {
          const id = created?.id;
          setCreated(null);
          router.push(`/app/${workspaceSlug}/developers/webhooks/${id}`);
        }}
      />
    </>
  );
}
