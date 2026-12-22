"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFooter } from "@/components/ui/dialog";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { WEBHOOK_EVENTS, webhookEvents, type WebhookEvent } from "@/lib/webhook-events";

export type EndpointValues = { url: string; description: string; events: WebhookEvent[] };

export function EndpointForm({ initial, submitLabel, onSubmit }: { initial: EndpointValues; submitLabel: string; onSubmit: (values: EndpointValues) => Promise<{ error: string; field?: string } | null> }) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<{ error: string; field?: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(await onSubmit(values));
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field>
        <Label htmlFor="endpoint-url">URL</Label>
        <Input id="endpoint-url" type="url" value={values.url} placeholder="https://example.com/webhooks/moult" onChange={(event) => setValues({ ...values, url: event.target.value })} aria-invalid={error?.field === "url" || undefined} aria-describedby={error ? "endpoint-error" : undefined} />
      </Field>
      <Field>
        <Label htmlFor="endpoint-description">Description (optional)</Label>
        <Input id="endpoint-description" value={values.description} maxLength={200} onChange={(event) => setValues({ ...values, description: event.target.value })} />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-sm font-medium">Events</legend>
        {WEBHOOK_EVENTS.map((event) => (
          <div key={event} className="flex items-start gap-2.5">
            <Checkbox
              id={`event-${event}`}
              className="mt-0.5"
              checked={values.events.includes(event)}
              onCheckedChange={(on) => setValues({ ...values, events: on === true ? [...values.events, event] : values.events.filter((item) => item !== event) })}
            />
            <label htmlFor={`event-${event}`} className="flex flex-col text-sm">
              <span className="font-mono text-xs leading-5">{event}</span>
              <span className="text-xs text-fg-muted">{webhookEvents[event]}</span>
            </label>
          </div>
        ))}
      </fieldset>
      {error ? <FieldError id="endpoint-error">{error.error}</FieldError> : null}
      <DialogFooter>
        <Button type="submit" variant="primary" loading={pending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
