"use client";

import { useState } from "react";
import { toast } from "sonner";
import { setSubdirectoryAction } from "@/app/(app)/app/site-actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";

type Value = { basePath: string; canonicalOrigin: string } | null;

/** Serve the changelog under a path on the customer's own site (D35). */
export function SubdirectorySettings({ workspaceSlug, current, upstream }: { workspaceSlug: string; current: Value; upstream: string }) {
  const [origin, setOrigin] = useState(current?.canonicalOrigin ?? "");
  const [basePath, setBasePath] = useState(current?.basePath ?? "/changelog");
  const [errors, setErrors] = useState<{ origin?: string; basePath?: string }>({});
  const [saving, setSaving] = useState(false);
  const dirty = origin !== (current?.canonicalOrigin ?? "") || basePath !== (current?.basePath ?? "/changelog");

  async function save() {
    setSaving(true);
    const result = await setSubdirectoryAction(workspaceSlug, { origin, basePath });
    setSaving(false);
    if (!result.ok) {
      setErrors(result.field === "basePath" ? { basePath: result.error } : { origin: result.error });
      return;
    }
    setErrors({});
    if (result.data) {
      setOrigin(result.data.canonicalOrigin);
      setBasePath(result.data.basePath);
    }
    toast.success("Subdirectory hosting is on.");
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5" role="group" aria-labelledby="subdirectory-title">
      <div className="flex flex-col gap-0.5">
        <h2 id="subdirectory-title" className="text-base font-semibold">
          Subdirectory
        </h2>
        <p className="text-sm text-fg-muted">
          Serve the changelog under a path on your own site, like example.com/changelog. Your server forwards that path to Moult. Set up forwarding first: once this is on, it’s the main address, and visitors to the Moult address are sent there.
        </p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field className="sm:col-span-2">
            <Label htmlFor="subdir-origin">Your site</Label>
            <Input
              id="subdir-origin"
              placeholder="https://example.com"
              inputMode="url"
              spellCheck={false}
              value={origin}
              aria-invalid={Boolean(errors.origin)}
              onChange={(event) => setOrigin(event.target.value)}
            />
            {errors.origin ? <FieldError>{errors.origin}</FieldError> : null}
          </Field>
          <Field>
            <Label htmlFor="subdir-path">Path</Label>
            <Input id="subdir-path" placeholder="/changelog" spellCheck={false} value={basePath} aria-invalid={Boolean(errors.basePath)} onChange={(event) => setBasePath(event.target.value)} />
            {errors.basePath ? <FieldError>{errors.basePath}</FieldError> : null}
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldHint>
            Forward <span className="font-mono">{`${basePath || "/changelog"}/*`}</span> and <span className="font-mono">{"/_moult/*"}</span> to <span className="font-mono">{upstream}</span>.{" "}
            <a href="/docs/guides/subdirectory" target="_blank" rel="noreferrer" className="text-accent-text underline underline-offset-2">
              Setup recipes
            </a>
          </FieldHint>
          <div className="flex gap-2">
            {current ? (
              <ConfirmDialog
                trigger={<Button variant="ghost">Turn off</Button>}
                title="Turn off subdirectory hosting?"
                description={`${current.canonicalOrigin}${current.basePath} stops being the main address. Readers who reach Moult directly are no longer redirected there.`}
                confirmLabel="Turn off"
                onConfirm={async () => {
                  const result = await setSubdirectoryAction(workspaceSlug, null);
                  if (!result.ok) return void toast.error(result.error);
                  setOrigin("");
                  setBasePath("/changelog");
                  toast.success("Subdirectory hosting is off.");
                }}
              />
            ) : null}
            <Button type="submit" variant="primary" loading={saving} disabled={!origin.trim() || (Boolean(current) && !dirty)}>
              {current ? "Save" : "Turn on"}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
