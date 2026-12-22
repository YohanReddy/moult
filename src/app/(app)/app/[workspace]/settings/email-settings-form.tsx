"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { saveEmailSettingsAction } from "../../email-actions";
import { Section } from "./section";

type Settings = { senderName: string; replyTo: string; postalAddress: string; emailOnPublish: boolean; tracking: boolean; privacyPolicyUrl: string };

/** Sender details and email choices. Until the three sender fields are filled in, nobody can subscribe and nothing is sent. */
export function EmailSettingsForm({ workspaceSlug, workspaceName, trackingAvailable, settings }: { workspaceSlug: string; workspaceName: string; trackingAvailable: boolean; settings: Settings | null }) {
  const [emailOnPublish, setEmailOnPublish] = useState(settings?.emailOnPublish ?? true);
  const [tracking, setTracking] = useState(settings?.tracking ?? false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    setPending(true);
    setError(null);
    const result = await saveEmailSettingsAction(workspaceSlug, {
      senderName: text("senderName"),
      replyTo: text("replyTo"),
      postalAddress: text("postalAddress"),
      privacyPolicyUrl: text("privacyPolicyUrl"),
      emailOnPublish,
      tracking,
    });
    setPending(false);
    if (result.ok) toast.success(settings ? "Email settings saved" : "Email is ready. People can subscribe now.");
    else setError({ message: result.error, field: result.field });
  }

  const hint = (name: keyof Settings, text: string) =>
    error?.field === name ? <FieldError id={`email-${name}-hint`}>{error.message}</FieldError> : <FieldHint id={`email-${name}-hint`}>{text}</FieldHint>;
  const aria = (name: keyof Settings) => ({ id: `email-${name}`, name, "aria-describedby": `email-${name}-hint`, "aria-invalid": error?.field === name ? true : undefined });

  return (
    <Section id="email" title="Email" description="Lets people subscribe to your changelog, and sends them updates when you publish.">
      <Card className="p-5">
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <Field>
            <Label htmlFor="email-senderName">Sender name</Label>
            <Input {...aria("senderName")} defaultValue={settings?.senderName ?? workspaceName} required maxLength={60} />
            {hint("senderName", "Who the emails are from. Also shown on the subscribe form.")}
          </Field>
          <Field>
            <Label htmlFor="email-replyTo">Reply-to address</Label>
            <Input {...aria("replyTo")} type="email" defaultValue={settings?.replyTo} required maxLength={254} />
            {hint("replyTo", "Replies go here. Emails are sent from Moult’s own address.")}
          </Field>
          <Field>
            <Label htmlFor="email-postalAddress">Postal address</Label>
            <Textarea {...aria("postalAddress")} rows={3} defaultValue={settings?.postalAddress} required maxLength={300} />
            {hint("postalAddress", "Shown at the bottom of every email, as anti-spam laws require.")}
          </Field>
          <Field>
            <Label htmlFor="email-privacyPolicyUrl">Privacy policy (optional)</Label>
            <Input {...aria("privacyPolicyUrl")} type="url" defaultValue={settings?.privacyPolicyUrl} maxLength={500} placeholder="https://" />
            {hint("privacyPolicyUrl", "Linked from the subscribe form.")}
          </Field>
          <div className="flex items-start justify-between gap-4 border-t pt-5">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="email-on-publish">Email subscribers when an update is published</Label>
              <p id="email-on-publish-hint" className="text-sm text-fg-muted">
                You can change this for each update. Updates with a release date more than a week ago are left out unless you turn them on.
              </p>
            </div>
            <Switch id="email-on-publish" checked={emailOnPublish} onCheckedChange={setEmailOnPublish} aria-describedby="email-on-publish-hint" />
          </div>
          {trackingAvailable ? (
            <div className="flex items-start justify-between gap-4 border-t pt-5">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="email-tracking">Track opens and clicks</Label>
                <p id="email-tracking-hint" className="text-sm text-fg-muted">
                  The subscribe form says so when this is on. Only people who subscribe from then on are tracked.
                </p>
              </div>
              <Switch id="email-tracking" checked={tracking} onCheckedChange={setTracking} aria-describedby="email-tracking-hint" />
            </div>
          ) : null}
          {error && !error.field ? <FieldError>{error.message}</FieldError> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={pending}>
              Save email settings
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}
