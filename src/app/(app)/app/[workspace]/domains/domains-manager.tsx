"use client";

import { Check, Copy, Globe, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { addDomainAction, checkDomainAction, removeDomainAction } from "@/app/(app)/app/site-actions";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, EmptyState } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { formatDate, formatRelative } from "@/lib/format";

type DnsRow = { type: string; name: string; value: string };
type Status = "pending_ownership" | "verifying" | "active" | "misconfigured" | "failed";
type Domain = {
  id: string;
  hostname: string;
  status: Status;
  ownershipRecord: DnsRow;
  dnsRecords: DnsRow[];
  lastError: string | null;
  lastCheckedAt: string | null;
  expiresAt: string | null;
  activatedAt: string | null;
};

const STATUS: { [K in Status]: { label: string; tone: BadgeTone } } = {
  pending_ownership: { label: "Confirm ownership", tone: "warning" },
  verifying: { label: "Waiting for DNS", tone: "warning" },
  active: { label: "Active", tone: "success" },
  misconfigured: { label: "Misconfigured", tone: "danger" },
  failed: { label: "Setup expired", tone: "danger" },
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
  );
}

function RecordsTable({ records, caption }: { records: DnsRow[]; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-subtle text-xs text-fg-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Type
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Name
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={`${record.type}-${record.name}-${record.value}`} className="border-t">
              <td className="px-3 py-2 font-mono text-xs">{record.type}</td>
              <td className="px-3 py-2">
                <span className="flex items-center gap-1 font-mono text-xs break-all">
                  {record.name}
                  <CopyButton value={record.name} label={`${record.type} name`} />
                </span>
              </td>
              <td className="px-3 py-2">
                <span className="flex items-center gap-1 font-mono text-xs break-all">
                  {record.value}
                  <CopyButton value={record.value} label={`${record.type} value`} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DomainCard({ workspaceSlug, domain }: { workspaceSlug: string; domain: Domain }) {
  const [checking, setChecking] = useState(false);
  const status = STATUS[domain.status];

  async function check() {
    setChecking(true);
    const result = await checkDomainAction(workspaceSlug, domain.id);
    setChecking(false);
    if (!result.ok) return toast.error(result.error);
    if (result.data.status === "active") toast.success(`${domain.hostname} is connected.`);
    else toast.info("Checked. Not ready yet; we keep checking automatically.");
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold break-all">{domain.hostname}</h2>
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
          </div>
          <p className="text-xs text-fg-subtle">
            {domain.lastCheckedAt ? `Checked ${formatRelative(domain.lastCheckedAt)}` : "Not checked yet"}
            {domain.activatedAt && domain.status === "active" ? ` · Connected ${formatDate(domain.activatedAt)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {domain.status !== "failed" ? (
            <Button variant="secondary" size="sm" loading={checking} onClick={check}>
              <RefreshCw aria-hidden /> Check now
            </Button>
          ) : null}
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm">
                <Trash2 aria-hidden /> Remove
              </Button>
            }
            title={`Remove ${domain.hostname}?`}
            description={
              domain.status === "active" || domain.status === "misconfigured"
                ? "Visitors to this domain stop seeing your changelog right away. Your Moult address becomes the main address again."
                : "The setup stops. You can add the domain again later."
            }
            confirmLabel="Remove domain"
            onConfirm={async () => {
              const result = await removeDomainAction(workspaceSlug, domain.id);
              if (result.ok) toast.success(`${domain.hostname} removed`);
              else toast.error(result.error);
            }}
          />
        </div>
      </div>

      {domain.status === "pending_ownership" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            <span className="font-medium">Step 1 of 2.</span> Add this TXT record at your DNS provider to prove you own the domain.
          </p>
          <RecordsTable records={[domain.ownershipRecord]} caption="Ownership record" />
          <p className="text-xs text-fg-subtle">
            Some providers add your domain to the name automatically; if so, enter only <span className="font-mono">_moult-verify</span>
            {domain.hostname.split(".").length > 2 ? <span className="font-mono">.{domain.hostname.split(".").slice(0, -2).join(".")}</span> : null}.
            {domain.expiresAt ? ` This claim expires ${formatDate(domain.expiresAt, "long")}.` : ""}
          </p>
        </div>
      ) : null}

      {(domain.status === "verifying" || domain.status === "misconfigured" || domain.status === "active") && domain.dnsRecords.length ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            {domain.status === "verifying" ? (
              <>
                <span className="font-medium">Step 2 of 2.</span> Ownership confirmed. Point the domain at Moult with these records.
              </>
            ) : domain.status === "misconfigured" ? (
              "These records are missing or changed. Your Moult address serves the changelog until they’re back."
            ) : (
              "DNS records in use. Keep them in place."
            )}
          </p>
          <RecordsTable records={domain.dnsRecords} caption="DNS records" />
          {domain.status === "verifying" && domain.expiresAt ? (
            <p className="text-xs text-fg-subtle">DNS changes can take up to a few hours. We check automatically until {formatDate(domain.expiresAt, "long")}.</p>
          ) : null}
        </div>
      ) : null}

      {domain.lastError && domain.status !== "active" ? (
        <p role="status" className={domain.status === "failed" || domain.status === "misconfigured" ? "text-sm text-danger-text" : "text-sm text-fg-muted"}>
          {domain.lastError}
          {domain.status === "failed" ? " Remove the domain and add it again to restart." : ""}
        </p>
      ) : null}
    </Card>
  );
}

export function DomainsManager({ workspaceSlug, domains }: { workspaceSlug: string; domains: Domain[] }) {
  const [hostname, setHostname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {domains.map((domain) => (
        <DomainCard key={domain.id} workspaceSlug={workspaceSlug} domain={domain} />
      ))}

      {domains.length === 0 ? (
        <Card>
          <EmptyState icon={<Globe />} title="No custom domain yet" description="Use a subdomain you own, like updates.example.com. You’ll add two DNS records; it usually takes a few minutes." />
          <form
            className="flex flex-col gap-2 border-t p-4 sm:p-5"
            onSubmit={async (event) => {
              event.preventDefault();
              setAdding(true);
              const result = await addDomainAction(workspaceSlug, hostname);
              setAdding(false);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              setError(null);
              setHostname("");
              toast.success("Domain added. Add the ownership record next.");
            }}
          >
            <Field>
              <Label htmlFor="hostname">Domain</Label>
              <div className="flex gap-2">
                <Input
                  id="hostname"
                  placeholder="updates.example.com"
                  autoComplete="off"
                  spellCheck={false}
                  value={hostname}
                  aria-invalid={Boolean(error)}
                  aria-describedby="hostname-hint"
                  onChange={(event) => setHostname(event.target.value)}
                />
                <Button type="submit" variant="primary" loading={adding} disabled={!hostname.trim()}>
                  Add domain
                </Button>
              </div>
              {error ? <FieldError>{error}</FieldError> : <FieldHint id="hostname-hint">A subdomain works best. Root domains need an A record, which some providers handle differently.</FieldHint>}
            </Field>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
