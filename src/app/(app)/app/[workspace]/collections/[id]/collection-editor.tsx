"use client";

import { ArrowLeft, FileText, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/updates/status-badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { SortableList } from "@/components/ui/sortable-list";
import type { UpdateStatus } from "@/lib/workflow";
import {
  addToCollectionAction,
  deleteCollectionAction,
  removeFromCollectionAction,
  reorderCollectionAction,
  updateCollectionAction,
} from "../../../taxonomy-actions";
import { searchUpdatesAction } from "../../../update-actions";
import { CollectionForm } from "../collection-form";

type Item = { id: string; title: string; status: UpdateStatus; trashed: boolean };
type Collection = { id: string; name: string; slug: string; description: string; items: Item[] };

function AddUpdatesDialog({
  workspaceSlug,
  collectionId,
  existing,
  onClose,
}: {
  workspaceSlug: string;
  collectionId: string;
  existing: Set<string>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; title: string; status: UpdateStatus }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchUpdatesAction(workspaceSlug, query.trim());
      if (!cancelled) setResults(result.ok ? result.data : []);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, workspaceSlug]);

  const candidates = (results ?? []).filter((item) => !existing.has(item.id));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader title="Add updates" description="New updates go to the end of the collection." />
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-fg-subtle" aria-hidden />
          <Input type="search" aria-label="Search updates" placeholder="Search updates" className="pl-8" value={query} autoFocus onChange={(event) => setQuery(event.target.value)} />
        </div>
        <fieldset className="flex max-h-72 flex-col overflow-y-auto rounded-md border" aria-label="Updates to add">
          {results === null ? (
            <p className="px-3 py-6 text-center text-sm text-fg-muted">Searching…</p>
          ) : candidates.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-fg-muted">No updates to add.</p>
          ) : (
            candidates.map((item) => (
              <label key={item.id} className="flex cursor-pointer items-center gap-3 border-b px-3 py-2 last:border-b-0 hover:bg-subtle">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={picked.has(item.id)}
                  onChange={(event) =>
                    setPicked((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(item.id);
                      else next.delete(item.id);
                      return next;
                    })
                  }
                />
                <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                <StatusBadge status={item.status} />
              </label>
            ))
          )}
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={picked.size === 0}
            onClick={async () => {
              setPending(true);
              const result = await addToCollectionAction(workspaceSlug, collectionId, [...picked]);
              setPending(false);
              if (!result.ok) return void toast.error(result.error);
              toast.success(`Added ${picked.size} ${picked.size === 1 ? "update" : "updates"}`);
              onClose();
            }}
          >
            Add {picked.size || ""} {picked.size === 1 ? "update" : "updates"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectionEditor({ workspaceSlug, canManage, collection }: { workspaceSlug: string; canManage: boolean; collection: Collection }) {
  const router = useRouter();
  const [order, setOrder] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const byId = new Map(collection.items.map((item) => [item.id, item]));
  const items = order ? order.map((id) => byId.get(id)).filter((item): item is Item => Boolean(item)) : collection.items;
  const base = `/app/${workspaceSlug}`;

  const reorder = async (ids: string[]) => {
    setOrder(ids);
    const result = await reorderCollectionAction(workspaceSlug, collection.id, ids);
    setOrder(null);
    if (!result.ok) toast.error(result.error);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <Link href={`${base}/collections`} className={buttonClasses({ variant: "ghost", size: "sm", className: "self-start" })}>
        <ArrowLeft aria-hidden /> Collections
      </Link>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">{collection.name}</h1>
          <p className="font-mono text-xs text-fg-subtle">{collection.slug}</p>
          {collection.description ? <p className="text-sm text-fg-muted">{collection.description}</p> : null}
        </div>
        {canManage ? (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil aria-hidden /> Edit
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden /> Delete
            </Button>
            <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add updates
            </Button>
          </div>
        ) : null}
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState
            icon={<FileText aria-hidden />}
            title="This collection is empty"
            description="Add updates, then drag them into the order you want."
            action={canManage ? <Button onClick={() => setAdding(true)}>Add updates</Button> : undefined}
          />
        </div>
      ) : (
        <div className="rounded-lg border bg-surface p-2">
          <SortableList
            items={items}
            label={`Updates in ${collection.name}`}
            itemLabel={(item) => item.title}
            disabled={!canManage}
            onReorder={reorder}
            renderItem={(item) => (
              <div className="flex min-h-11 items-center gap-3 rounded-md px-2">
                <span className="w-6 text-right text-xs text-fg-subtle tabular-nums">{items.indexOf(item) + 1}</span>
                <Link href={`${base}/updates/${item.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                  {item.title}
                </Link>
                <StatusBadge status={item.status} trashed={item.trashed} />
                {canManage ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${item.title} from the collection`}
                    onClick={async () => {
                      const result = await removeFromCollectionAction(workspaceSlug, collection.id, item.id);
                      if (result.ok) toast.success("Removed from the collection");
                      else toast.error(result.error);
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                ) : null}
              </div>
            )}
          />
        </div>
      )}

      {adding ? (
        <AddUpdatesDialog workspaceSlug={workspaceSlug} collectionId={collection.id} existing={new Set(collection.items.map((item) => item.id))} onClose={() => setAdding(false)} />
      ) : null}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader title="Edit collection" />
          <CollectionForm
            initial={{ name: collection.name, slug: collection.slug, description: collection.description }}
            submitLabel="Save collection"
            onCancel={() => setEditing(false)}
            onSubmit={async (values) => {
              const result = await updateCollectionAction(workspaceSlug, collection.id, values);
              if (!result.ok) return { message: result.error, field: result.field };
              toast.success("Collection saved");
              setEditing(false);
              return null;
            }}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${collection.name}?`}
        description="The collection is deleted. The updates in it are kept."
        confirmLabel="Delete collection"
        onConfirm={async () => {
          const result = await deleteCollectionAction(workspaceSlug, collection.id);
          if (!result.ok) return void toast.error(result.error);
          toast.success("Collection deleted");
          router.push(`${base}/collections`);
        }}
      />
    </div>
  );
}
