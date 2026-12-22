"use client";

import { ChevronRight, ScrollText, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { auditAreaLabels, auditLabel } from "@/lib/audit-labels";
import { cn } from "@/lib/cn";
import { formatInZone } from "@/lib/timezone";

type Entry = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
};
type Query = Partial<Record<"area" | "actor" | "from" | "to" | "cursor", string>>;

const ANY = "any";

/** The most useful single detail of an entry: what it was about. */
function subject(entry: Entry) {
  const { title, name } = entry.metadata;
  if (typeof title === "string") return title;
  if (typeof name === "string") return name;
  return null;
}

function details(entry: Entry, timezone: string) {
  const meta = entry.metadata;
  const parts: string[] = [];
  if (typeof meta.note === "string") parts.push(`Note: ${meta.note}`);
  if (typeof meta.scheduledFor === "string") parts.push(`For ${formatInZone(meta.scheduledFor, timezone)}`);
  if (entry.action === "member.role_changed" && typeof meta.from === "string" && typeof meta.to === "string") parts.push(`${meta.from} → ${meta.to}`);
  if (typeof meta.source === "string") parts.push(`From ${meta.source}`);
  if (typeof meta.reason === "string") parts.push(meta.reason);
  if (entry.action === "content.imported") parts.push(`${Number(meta.created)} created, ${Number(meta.updated)} replaced, ${Number(meta.skipped)} skipped, ${Number(meta.failed)} with errors`);
  if (entry.action === "content.exported") parts.push(`${Number(meta.updates)} ${meta.updates === 1 ? "update" : "updates"}`);
  if (entry.action === "workspace.settings_changed") {
    for (const [key, value] of Object.entries(meta)) {
      const change = value as { from?: unknown; to?: unknown } | null;
      if (change && typeof change === "object" && "to" in change) parts.push(`${key}: ${String(change.from)} → ${String(change.to)}`);
    }
  }
  return parts.join(" · ");
}

export function AuditLog({
  workspaceSlug,
  timezone,
  query,
  areas,
  actors,
  entries,
  nextCursor,
}: {
  workspaceSlug: string;
  timezone: string;
  query: Query;
  areas: string[];
  actors: { id: string; name: string }[];
  entries: Entry[];
  nextCursor: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const base = `/app/${workspaceSlug}/audit`;
  const hrefWith = (patch: Query) => {
    const merged: Query = { ...query, ...patch };
    if (!("cursor" in patch)) delete merged.cursor;
    const search = new URLSearchParams(Object.entries(merged).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
    return search ? `${base}?${search}` : base;
  };
  const navigate = (patch: Query) => start(() => router.replace(hrefWith(patch), { scroll: false }));
  const filtered = Boolean(query.area || query.actor || query.from || query.to);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-fg-muted">Every status change, deletion, role change and settings change, newest first. Times in {timezone.replaceAll("_", " ")}.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Select value={query.area ?? ANY} onValueChange={(value) => navigate({ area: value === ANY ? undefined : value })}>
          <SelectTrigger aria-label="Area" className="h-8 w-40 text-sm">
            <SelectValue>{query.area ? (auditAreaLabels[query.area] ?? query.area) : "Everything"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Everything</SelectItem>
            {areas.map((area) => (
              <SelectItem key={area} value={area}>
                {auditAreaLabels[area] ?? area}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={query.actor ?? ANY} onValueChange={(value) => navigate({ actor: value === ANY ? undefined : value })}>
          <SelectTrigger aria-label="Person" className="h-8 w-44 text-sm">
            <SelectValue>{actors.find((actor) => actor.id === query.actor)?.name ?? "Everyone"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Everyone</SelectItem>
            {actors.map((actor) => (
              <SelectItem key={actor.id} value={actor.id}>
                {actor.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Label htmlFor="audit-from" className="text-xs text-fg-muted">
            From
          </Label>
          <Input id="audit-from" type="date" className="h-8 w-36 text-sm" value={query.from ?? ""} max={query.to} onChange={(event) => navigate({ from: event.target.value || undefined })} />
          <Label htmlFor="audit-to" className="text-xs text-fg-muted">
            To
          </Label>
          <Input id="audit-to" type="date" className="h-8 w-36 text-sm" value={query.to ?? ""} min={query.from} onChange={(event) => navigate({ to: event.target.value || undefined })} />
        </div>
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => navigate({ area: undefined, actor: undefined, from: undefined, to: undefined })}>
            <X aria-hidden /> Clear filters
          </Button>
        ) : null}
      </div>
      <div className={cn("flex flex-col gap-4 transition-opacity", pending && "opacity-60")} aria-busy={pending}>
        {entries.length === 0 ? (
          <div className="rounded-lg border bg-surface">
            <EmptyState icon={<ScrollText aria-hidden />} title="No entries" description={filtered ? "Nothing matches these filters." : "Activity in this workspace shows up here."} />
          </div>
        ) : (
          <ol className="flex flex-col divide-y rounded-lg border bg-surface">
            {entries.map((entry) => {
              const about = subject(entry);
              const extra = details(entry, timezone);
              return (
                <li key={entry.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <time dateTime={entry.createdAt} className="shrink-0 text-xs text-fg-subtle tabular-nums sm:w-48 sm:pt-0.5">
                    {formatInZone(entry.createdAt, timezone)}
                  </time>
                  <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                    <p>
                      <span className="font-medium">{entry.actorName ?? (entry.action === "update.publish" ? "Scheduler" : typeof entry.metadata.source === "string" ? "GitHub" : "System")}</span> {auditLabel(entry.action)}
                      {about ? (
                        <>
                          {": "}
                          {entry.targetType === "update" && entry.targetId && entry.action !== "update.purged" ? (
                            <Link href={`/app/${workspaceSlug}/updates/${entry.targetId}`} className="font-medium hover:underline">
                              {about}
                            </Link>
                          ) : (
                            <span className="font-medium">{about}</span>
                          )}
                        </>
                      ) : null}
                    </p>
                    {extra ? <p className="text-xs break-words text-fg-muted">{extra}</p> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {nextCursor || query.cursor ? (
          <div className="flex justify-end gap-2">
            {query.cursor ? (
              <Link href={hrefWith({ cursor: undefined })} scroll={false} className={buttonClasses({ size: "sm", variant: "ghost" })}>
                Newest
              </Link>
            ) : null}
            {nextCursor ? (
              <Link href={hrefWith({ cursor: nextCursor })} scroll={false} className={buttonClasses({ size: "sm" })}>
                Older <ChevronRight aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
