"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Label, Textarea } from "@/components/ui/field";
import { saveAiSettingsAction } from "../../ai-actions";
import { Section } from "./section";

export function AiSettingsForm({ workspaceSlug, inPlan, enabled: initial, voiceGuide }: { workspaceSlug: string; inPlan: boolean; enabled: boolean; voiceGuide: string }) {
  const [enabled, setEnabled] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await saveAiSettingsAction(workspaceSlug, { enabled, voiceGuide: String(form.get("voiceGuide")) });
    setPending(false);
    if (result.ok) toast.success("AI settings saved");
    else setError(result.error);
  }

  return (
    <Section id="ai" title="AI" description="Suggests drafts, rewrites and translations. A person reviews every suggestion, and AI never publishes.">
      {inPlan ? (
        <Card className="p-5">
          <form onSubmit={onSubmit} className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="ai-enabled">Use AI in this workspace</Label>
                <p id="ai-enabled-hint" className="text-sm text-fg-muted">
                  The updates people ask about, and recent published ones, are sent to an AI provider that does not train on them.{" "}
                  <Link href="/docs/ai" className="text-accent-text underline underline-offset-2">
                    What is sent
                  </Link>
                </p>
              </div>
              <Switch id="ai-enabled" checked={enabled} onCheckedChange={setEnabled} aria-describedby="ai-enabled-hint" />
            </div>
            <Field>
              <Label htmlFor="ai-voice">Voice guide (optional)</Label>
              <Textarea id="ai-voice" name="voiceGuide" rows={4} maxLength={2_000} defaultValue={voiceGuide} aria-describedby="ai-voice-hint" />
              <FieldHint id="ai-voice-hint">How your updates should sound, such as “Say you, not users. Short sentences. No exclamation marks.”</FieldHint>
            </Field>
            {error ? <FieldError role="alert">{error}</FieldError> : null}
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={pending}>
                Save AI settings
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <PlanNotice>AI features need the Pro plan.</PlanNotice>
      )}
    </Section>
  );
}
