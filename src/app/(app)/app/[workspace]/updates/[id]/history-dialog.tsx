"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import { Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import type { DiffLine } from "@/lib/diff";
import { formatRelative } from "@/lib/format";
import { compareRevisionsAction, restoreRevisionAction } from "../../../update-actions";

export type Revision = { id: string; reason: string; title: string; authorName: string | null; createdAt: string };
type Snapshot = { title: string; summary: string; contentMdx: string };
type Comparison = { title: { from: string; to: string }; summary: { from: string; to: string }; lines: DiffLine[] };

const reasonLabels: Record<string, string> = { autosave: "Autosaved", publish: "Published", restore: "Restored", duplicate: "Duplicated", import: "Imported" };
const CURRENT = "current";

/** Lines within this distance of a change stay visible; longer unchanged runs collapse. */
const CONTEXT = 3;

function DiffView({ lines }: { lines: DiffLine[] }) {
  const changed = lines.map((line) => line.type !== "equal");
  if (!changed.some(Boolean)) return <p className="px-3 py-6 text-center text-sm text-fg-muted">The content is the same.</p>;
  const near = (index: number) => {
    for (let i = Math.max(0, index - CONTEXT); i <= Math.min(lines.length - 1, index + CONTEXT); i += 1) if (changed[i]) return true;
    return false;
  };
  const rows: (DiffLine | { type: "gap"; count: number })[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (near(i)) {
      rows.push(lines[i]);
      continue;
    }
    const last = rows.at(-1);
    if (last && last.type === "gap") last.count += 1;
    else rows.push({ type: "gap", count: 1 });
  }
  return (
    <table className="w-full border-collapse font-mono text-xs">
      <caption className="sr-only">Line changes. Removed lines are marked with a minus, added lines with a plus.</caption>
      <tbody>
        {rows.map((row, index) =>
          row.type === "gap" ? (
            <tr key={index} className="bg-subtle text-fg-subtle">
              <td colSpan={4} className="px-3 py-1">
                {row.count} unchanged {row.count === 1 ? "line" : "lines"}
              </td>
            </tr>
          ) : (
            <tr
              key={index}
              className={cn(
                row.type === "add" && "bg-success-subtle text-success-subtle-fg",
                row.type === "remove" && "bg-danger-subtle text-danger-subtle-fg",
              )}
            >
              <td className="w-10 px-2 text-right align-top text-fg-subtle tabular-nums select-none">{row.oldLine ?? ""}</td>
              <td className="w-10 px-2 text-right align-top text-fg-subtle tabular-nums select-none">{row.newLine ?? ""}</td>
              <td className="w-4 align-top select-none" aria-label={row.type === "add" ? "Added" : row.type === "remove" ? "Removed" : undefined}>
                {row.type === "add" ? "+" : row.type === "remove" ? "−" : ""}
              </td>
              <td className="pr-3 break-all whitespace-pre-wrap">{row.text || " "}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

export function HistoryDialog({
  open,
  onOpenChange,
  revisions,
  workspaceSlug,
  updateId,
  canRestore,
  beforeRestore,
  onRestored,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  revisions: Revision[];
  workspaceSlug: string;
  updateId: string;
  canRestore: boolean;
  beforeRestore: () => Promise<void>;
  onRestored: (snapshot: Snapshot) => void;
}) {
  const [selected, setSelected] = useState<string | null>(revisions[0]?.id ?? null);
  const [compareTo, setCompareTo] = useState<string>(CURRENT);
  // The latest answer, tagged with the pair it compares; loading until it matches the current pair.
  const [answer, setAnswer] = useState<{ key: string; comparison?: Comparison; error?: string } | null>(null);
  const key = `${selected}:${compareTo}`;
  const loading = open && Boolean(selected) && answer?.key !== key;
  const comparison = answer?.key === key ? (answer.comparison ?? null) : null;
  const error = answer?.key === key ? (answer.error ?? null) : null;

  useEffect(() => {
    if (!open || !selected) return;
    let cancelled = false;
    const requested = `${selected}:${compareTo}`;
    compareRevisionsAction(workspaceSlug, updateId, selected, compareTo).then((result) => {
      if (cancelled) return;
      setAnswer(result.ok ? { key: requested, comparison: result.data } : { key: requested, error: result.error });
    });
    return () => {
      cancelled = true;
    };
  }, [open, selected, compareTo, workspaceSlug, updateId]);

  const label = (revision: Revision) => `${reasonLabels[revision.reason] ?? revision.reason}, ${formatRelative(revision.createdAt)}`;
  const selectedRevision = revisions.find((revision) => revision.id === selected);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader
          title="History"
          description="A snapshot is kept every ten minutes while you edit, on every publish and on every restore. Restoring adds a new snapshot, so nothing is lost."
        />
        {revisions.length === 0 ? (
          <p className="text-sm text-fg-muted">No snapshots yet. The first one appears after your first edit.</p>
        ) : (
          <div className="flex min-h-0 flex-col gap-4 md:flex-row">
            <ol aria-label="Snapshots" className="flex max-h-48 shrink-0 flex-col gap-0.5 overflow-y-auto md:max-h-112 md:w-60">
              {revisions.map((revision) => (
                <li key={revision.id}>
                  <button
                    type="button"
                    aria-pressed={revision.id === selected}
                    onClick={() => setSelected(revision.id)}
                    className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-subtle aria-pressed:bg-muted"
                  >
                    <span className="truncate text-sm font-medium">{revision.title}</span>
                    <span className="text-xs text-fg-muted">
                      {label(revision)}
                      {revision.authorName ? ` · ${revision.authorName}` : null}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="compare-to">Compare with</Label>
                  <Select value={compareTo} onValueChange={setCompareTo}>
                    <SelectTrigger id="compare-to" className="h-8 w-64 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CURRENT}>Current draft</SelectItem>
                      {revisions
                        .filter((revision) => revision.id !== selected)
                        .map((revision) => (
                          <SelectItem key={revision.id} value={revision.id}>
                            {label(revision)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                {canRestore && selectedRevision ? (
                  <ConfirmDialog
                    trigger={<Button size="sm">Restore this snapshot</Button>}
                    title="Restore this snapshot?"
                    description="The draft is replaced with this snapshot. The current draft stays in history, so you can come back to it."
                    confirmLabel="Restore snapshot"
                    confirmVariant="primary"
                    onConfirm={async () => {
                      await beforeRestore();
                      const result = await restoreRevisionAction(workspaceSlug, updateId, selectedRevision.id);
                      if (!result.ok) {
                        toast.error(result.error);
                        return;
                      }
                      onRestored(result.data);
                      onOpenChange(false);
                      toast.success("Snapshot restored");
                    }}
                  />
                ) : null}
              </div>
              <div className="relative max-h-112 min-h-40 overflow-auto rounded-md border" aria-busy={loading}>
                {loading ? (
                  <div className="absolute inset-0 grid place-items-center bg-surface/80">
                    <LoaderCircle className="size-5 animate-spin text-fg-subtle" aria-label="Loading changes" />
                  </div>
                ) : null}
                {error ? (
                  <p role="alert" className="px-3 py-6 text-center text-sm text-danger-text">
                    {error}
                  </p>
                ) : comparison ? (
                  <div className="flex flex-col">
                    {comparison.title.from !== comparison.title.to || comparison.summary.from !== comparison.summary.to ? (
                      <dl className="flex flex-col gap-1 border-b px-3 py-2 text-xs">
                        {comparison.title.from !== comparison.title.to ? (
                          <div>
                            <dt className="inline font-medium">Title: </dt>
                            <dd className="inline">
                              <del className="text-danger-text">{comparison.title.from}</del> → <ins className="text-success-subtle-fg no-underline">{comparison.title.to}</ins>
                            </dd>
                          </div>
                        ) : null}
                        {comparison.summary.from !== comparison.summary.to ? (
                          <div>
                            <dt className="inline font-medium">Summary changed: </dt>
                            <dd className="inline text-fg-muted">{comparison.summary.to || "(now empty)"}</dd>
                          </div>
                        ) : null}
                      </dl>
                    ) : null}
                    <DiffView lines={comparison.lines} />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
