"use client";

import { KeyRound, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { createApiKeyAction, revokeApiKeyAction } from "@/app/(app)/app/developer-actions";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { Card, EmptyState } from "@/components/ui/feedback";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, formatRelative } from "@/lib/format";
import { PUBLISHING_SCOPES, SCOPES, scopeLabels, type Scope } from "@/lib/scopes";
import { PageHeader } from "../page-header";
import { SecretDialog } from "../secret-dialog";

type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdByName: string | null;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  state: "active" | "expired" | "revoked";
};

const EXPIRY = { "30": "In 30 days", "90": "In 90 days", "365": "In a year", never: "Never" } as const;
type Expiry = keyof typeof EXPIRY;

function CreateKey({ workspaceSlug, onCreated }: { workspaceSlug: string; onCreated: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(PUBLISHING_SCOPES);
  const [expires, setExpires] = useState<Expiry>("90");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    const result = await createApiKeyAction(workspaceSlug, { name, scopes, expires });
    setPending(false);
    if (!result.ok) return setError({ field: result.field, message: result.error });
    setOpen(false);
    setName("");
    setError(null);
    onCreated(result.data.key);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus aria-hidden /> Create key
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-11/12 max-w-xl overflow-y-auto">
        <DialogHeader title="Create an API key" description="It can do only what you allow here. The key is shown once." />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <Label htmlFor="key-name">Name</Label>
            <Input id="key-name" value={name} maxLength={80} placeholder="GitHub Actions" onChange={(event) => setName(event.target.value)} aria-invalid={error?.field === "name" || undefined} aria-describedby={error?.field === "name" ? "key-name-error" : undefined} />
            {error?.field === "name" ? <FieldError id="key-name-error">{error.message}</FieldError> : null}
          </Field>
          <Field>
            <Label htmlFor="key-expires">Expires</Label>
            <Select value={expires} onValueChange={(value) => setExpires(value as Expiry)}>
              <SelectTrigger id="key-expires">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(EXPIRY) as Expiry[]).map((value) => (
                  <SelectItem key={value} value={value}>
                    {EXPIRY[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <fieldset className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <legend className="pb-2 text-sm font-medium">Scopes</legend>
            {SCOPES.map((scope) => (
              <div key={scope} className="flex items-start gap-2.5">
                <Checkbox id={`scope-${scope}`} className="mt-0.5" checked={scopes.includes(scope)} onCheckedChange={(on) => setScopes((current) => (on === true ? [...current, scope] : current.filter((item) => item !== scope)))} />
                <label htmlFor={`scope-${scope}`} className="flex flex-col text-sm">
                  <span className="font-mono text-xs leading-5">{scope}</span>
                  <span className="text-xs text-fg-muted">{scopeLabels[scope]}</span>
                </label>
              </div>
            ))}
          </fieldset>
          {error && error.field !== "name" ? <FieldError>{error.message}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" variant="primary" loading={pending}>
              Create key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function KeysManager({ workspaceSlug, keys, available }: { workspaceSlug: string; keys: ApiKey[]; /** Whether the plan includes the API. */ available: boolean }) {
  const [secret, setSecret] = useState<string | null>(null);
  const create = available ? <CreateKey workspaceSlug={workspaceSlug} onCreated={setSecret} /> : undefined;

  async function revoke(key: ApiKey) {
    const result = await revokeApiKeyAction(workspaceSlug, key.id);
    if (result.ok) toast.success(`${key.name} is revoked.`);
    else toast.error(result.error);
  }

  return (
    <>
      <PageHeader title="API keys" docs={{ href: "/docs/api", label: "Read the API docs" }} action={keys.length ? create : undefined}>
        Let scripts, CI and other tools work with this workspace.
      </PageHeader>
      {available ? null : <PlanNotice>{keys.length ? "The API is part of the Pro plan. Your keys are kept, but don’t work right now." : "The API is part of the Pro plan."}</PlanNotice>}
      <SecretDialog title="Copy your API key" description="This is the only time it is shown. Keep it somewhere safe, like your CI's secrets." label="API key" secret={secret} onClose={() => setSecret(null)} />
      {keys.length ? (
        <Card>
          <ul className="flex flex-col divide-y">
            {keys.map((key) => (
              <li key={key.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold break-words">{key.name}</h2>
                    <code className="font-mono text-xs text-fg-muted">{key.prefix}…</code>
                    {key.state === "active" ? null : <Badge tone={key.state === "expired" ? "warning" : "neutral"}>{key.state === "expired" ? "Expired" : "Revoked"}</Badge>}
                  </div>
                  <p className="font-mono text-xs break-words text-fg-muted">{key.scopes.join(", ")}</p>
                  <p className="text-xs text-fg-subtle">
                    Created {formatDate(key.createdAt)}
                    {key.createdByName ? ` by ${key.createdByName}` : ""} · {key.lastUsedAt ? `Used ${formatRelative(key.lastUsedAt)}` : "Never used"}
                    {key.state === "active" ? ` · ${key.expiresAt ? `Expires ${formatDate(key.expiresAt)}` : "Never expires"}` : ""}
                  </p>
                </div>
                {key.state === "active" ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="secondary" size="sm" aria-label={`Revoke ${key.name}`}>
                        Revoke
                      </Button>
                    }
                    title={`Revoke ${key.name}?`}
                    description="Anything using this key stops working right away. This cannot be undone."
                    confirmLabel="Revoke key"
                    onConfirm={() => revoke(key)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<KeyRound aria-hidden />} title="No API keys yet" description="Create one to publish from CI or to connect your own tools." action={create} />
        </Card>
      )}
    </>
  );
}
