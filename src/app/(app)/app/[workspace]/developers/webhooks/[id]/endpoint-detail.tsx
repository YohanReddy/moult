"use client";

import { ArrowLeft, ChevronRight, Inbox, RotateCw, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { deleteEndpointAction, redeliverAction, rotateSecretAction, sendTestEventAction, updateEndpointAction } from "@/app/(app)/app/developer-actions";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { ConfirmDialog, Dialog, DialogContent, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { Card, EmptyState } from "@/components/ui/feedback";
import { formatInZone } from "@/lib/timezone";
import type { WebhookEvent } from "@/lib/webhook-events";
import { SecretDialog } from "../../secret-dialog";
import { EndpointForm } from "../endpoint-form";
import { endpointState } from "../endpoint-state";

type Endpoint = { id: string; url: string; description: string; events: WebhookEvent[]; enabled: boolean; disabledReason: string | null; failingSince: string | null };
type Delivery = {
  id: string;
  event: string;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  responseStatus: number | null;
  responseBody: string | null;
  durationMs: number | null;
  error: string | null;
  payload: string;
  createdAt: string;
  nextAttemptAt: string | null;
};

function deliveryState({ status, attempts }: Delivery): { label: string; tone: BadgeTone } {
  if (status === "delivered") return { label: "Delivered", tone: "success" };
  if (status === "failed") return { label: "Failed", tone: "danger" };
  return attempts ? { label: "Retrying", tone: "warning" } : { label: "Waiting", tone: "neutral" };
}

function Block({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className="text-xs font-medium text-fg-muted">{title}</h4>
      <pre className="max-h-64 overflow-auto rounded-md border bg-subtle p-3 font-mono text-xs leading-5" tabIndex={0} aria-label={title}>
        {children}
      </pre>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

function DeliveryRow({ delivery, timezone, canSend, onRedeliver }: { delivery: Delivery; timezone: string; canSend: boolean; onRedeliver: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const state = deliveryState(delivery);
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-subtle [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-90" />
          <Badge tone={state.tone}>{state.label}</Badge>
          <span className="font-mono text-xs">{delivery.event}</span>
          <time dateTime={delivery.createdAt} className="ml-auto text-xs text-fg-subtle tabular-nums">
            {formatInZone(delivery.createdAt, timezone)}
          </time>
        </summary>
        <div className="flex flex-col gap-4 border-t bg-canvas px-4 py-4 text-sm">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fact label="Attempts">{delivery.attempts}</Fact>
            <Fact label="Response">{delivery.responseStatus ?? "None"}</Fact>
            <Fact label="Duration">{delivery.durationMs === null ? "None" : `${delivery.durationMs} ms`}</Fact>
            <Fact label="Next attempt">{delivery.nextAttemptAt ? formatInZone(delivery.nextAttemptAt, timezone) : "None"}</Fact>
          </dl>
          {delivery.error ? <p className="text-danger-text">{delivery.error}</p> : null}
          {delivery.responseBody ? <Block title="Response body">{delivery.responseBody}</Block> : null}
          <Block title="Payload">{delivery.payload}</Block>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs break-all text-fg-subtle">{delivery.id}</span>
            {delivery.status !== "pending" && canSend ? (
              <Button
                variant="secondary"
                size="sm"
                loading={pending}
                onClick={async () => {
                  setPending(true);
                  await onRedeliver();
                  setPending(false);
                }}
              >
                <RotateCw aria-hidden /> Redeliver
              </Button>
            ) : null}
          </div>
        </div>
      </details>
    </li>
  );
}

export function EndpointDetail({ workspaceSlug, timezone, endpoint, deliveries, nextCursor, firstPage }: { workspaceSlug: string; timezone: string; endpoint: Endpoint; deliveries: Delivery[]; nextCursor: string | null; firstPage: boolean }) {
  const router = useRouter();
  const list = `/app/${workspaceSlug}/developers/webhooks`;
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState<"test" | "toggle" | null>(null);
  const state = endpointState(endpoint);

  const report = (result: Awaited<ReturnType<typeof sendTestEventAction>>) => {
    if (!result.ok) toast.error(result.error);
    else if (result.data.delivered) toast.success("Your server accepted the event.");
    else toast.error(result.data.error ?? "The event was not delivered.");
  };

  return (
    <>
      <Link href={list} className="inline-flex w-fit items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> All webhooks
      </Link>
      <Card className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-base font-semibold break-all">{endpoint.url}</h1>
            <Badge tone={state.tone} dot className="w-fit">
              {state.label}
            </Badge>
            {endpoint.description ? <p className="text-sm text-fg-muted">{endpoint.description}</p> : null}
            <p className="font-mono text-xs break-words text-fg-subtle">{endpoint.events.join(", ")}</p>
          </div>
          <Switch
            aria-label="Send events"
            checked={endpoint.enabled}
            disabled={busy === "toggle"}
            onCheckedChange={async (enabled) => {
              setBusy("toggle");
              const result = await updateEndpointAction(workspaceSlug, endpoint.id, { enabled });
              setBusy(null);
              if (!result.ok) toast.error(result.error);
            }}
          />
        </div>
        {endpoint.disabledReason ? <p className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-subtle-fg">Moult turned this webhook off. {endpoint.disabledReason} Turn it on again once your server is ready, then redeliver what it missed.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={busy === "test"}
            disabled={!endpoint.enabled}
            onClick={async () => {
              setBusy("test");
              report(await sendTestEventAction(workspaceSlug, endpoint.id));
              setBusy(null);
            }}
          >
            <Send aria-hidden /> Send test event
          </Button>
          <Dialog open={editing} onOpenChange={setEditing}>
            <DialogTrigger asChild>
              <Button variant="secondary" size="sm">
                Edit
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-11/12 overflow-y-auto">
              <DialogHeader title="Edit webhook" />
              <EndpointForm
                initial={{ url: endpoint.url, description: endpoint.description, events: endpoint.events }}
                submitLabel="Save"
                onSubmit={async (values) => {
                  const result = await updateEndpointAction(workspaceSlug, endpoint.id, values);
                  if (!result.ok) return result;
                  setEditing(false);
                  toast.success("Webhook saved.");
                  return null;
                }}
              />
            </DialogContent>
          </Dialog>
          <ConfirmDialog
            trigger={
              <Button variant="secondary" size="sm">
                Rotate secret
              </Button>
            }
            title="Rotate the signing secret?"
            description="You get a new secret now. For the next 24 hours requests are signed with both, so you can switch your server without missing events."
            confirmLabel="Rotate secret"
            confirmVariant="primary"
            onConfirm={async () => {
              const result = await rotateSecretAction(workspaceSlug, endpoint.id);
              if (result.ok) setSecret(result.data.secret);
              else toast.error(result.error);
            }}
          />
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm">
                Delete
              </Button>
            }
            title="Delete this webhook?"
            description="Your server stops getting events, and the delivery log is deleted with it."
            confirmLabel="Delete webhook"
            onConfirm={async () => {
              const result = await deleteEndpointAction(workspaceSlug, endpoint.id);
              if (!result.ok) return void toast.error(result.error);
              toast.success("Webhook deleted.");
              router.push(list);
            }}
          />
        </div>
      </Card>
      <SecretDialog title="Copy the new signing secret" description="This is the only time it is shown. The old one keeps working for 24 hours." label="Signing secret" secret={secret} onClose={() => setSecret(null)} />

      <section aria-labelledby="deliveries" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="deliveries" className="text-sm font-semibold">
            Deliveries
          </h2>
          <Button variant="ghost" size="sm" onClick={() => router.refresh()}>
            <RotateCw aria-hidden /> Refresh
          </Button>
        </div>
        <Card className="overflow-hidden">
          {deliveries.length ? (
            <ol className="flex flex-col divide-y">
              {deliveries.map((delivery) => (
                <DeliveryRow key={delivery.id} delivery={delivery} timezone={timezone} canSend={endpoint.enabled} onRedeliver={async () => report(await redeliverAction(workspaceSlug, delivery.id))} />
              ))}
            </ol>
          ) : (
            <EmptyState icon={<Inbox aria-hidden />} title="Nothing sent yet" description="Events show up here with your server's answer. Send a test event to try it." />
          )}
        </Card>
        {nextCursor || !firstPage ? (
          <div className="flex justify-end gap-2">
            {firstPage ? null : (
              <Link href={`${list}/${endpoint.id}`} className={buttonClasses({ size: "sm", variant: "ghost" })}>
                Newest
              </Link>
            )}
            {nextCursor ? (
              <Link href={`${list}/${endpoint.id}?cursor=${encodeURIComponent(nextCursor)}`} className={buttonClasses({ size: "sm" })}>
                Older <ChevronRight aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>
    </>
  );
}
