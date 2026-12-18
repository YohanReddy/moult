"use client";

import { GitMerge, MoreHorizontal, Pencil, Tags, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deleteTagAction, mergeTagsAction, renameTagAction } from "../../taxonomy-actions";

type Tag = { id: string; name: string; slug: string; updateCount: number };
type Mode = { kind: "rename" | "merge" | "delete"; tag: Tag } | null;

const plural = (count: number) => `${count} ${count === 1 ? "update" : "updates"}`;

function RenameDialog({ workspaceSlug, tag, onClose }: { workspaceSlug: string; tag: Tag; onClose: () => void }) {
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = await renameTagAction(workspaceSlug, tag.id, name);
    setPending(false);
    if (!result.ok) return setError(result.error);
    toast.success("Tag renamed");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader title={`Rename ${tag.name}`} description={`The new name shows on all ${plural(tag.updateCount)} with this tag.`} />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <Label htmlFor="tag-name">Name</Label>
            <Input
              id="tag-name"
              value={name}
              required
              maxLength={40}
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "tag-name-error" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
            {error ? <FieldError id="tag-name-error">{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MergeDialog({ workspaceSlug, tag, tags, onClose }: { workspaceSlug: string; tag: Tag; tags: Tag[]; onClose: () => void }) {
  const targets = tags.filter((candidate) => candidate.id !== tag.id);
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const targetName = targets.find((candidate) => candidate.id === target)?.name ?? "";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = await mergeTagsAction(workspaceSlug, tag.id, target);
    setPending(false);
    if (!result.ok) return void toast.error(result.error);
    toast.success(`Merged into ${targetName}`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader title={`Merge ${tag.name}`} description={`Its ${plural(tag.updateCount)} move to the tag you pick, then ${tag.name} is deleted.`} />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <Label htmlFor="merge-target">Merge into</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger id="merge-target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldHint>This cannot be undone.</FieldHint>
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={pending} disabled={!target}>
              Merge tags
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TagsManager({ workspaceSlug, canManage, tags }: { workspaceSlug: string; canManage: boolean; tags: Tag[] }) {
  const [mode, setMode] = useState<Mode>(null);
  const [filter, setFilter] = useState("");
  const visible = tags.filter((tag) => tag.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const close = () => setMode(null);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Tags</h1>
        <p className="text-sm text-fg-muted">Tags are created as you add them to updates. Rename, merge or delete them here.</p>
      </div>
      {tags.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState icon={<Tags aria-hidden />} title="No tags yet" description="Add tags in the details panel of an update. They show up here." />
        </div>
      ) : (
        <>
          <Input type="search" aria-label="Filter tags" placeholder="Filter tags" className="sm:w-64" value={filter} onChange={(event) => setFilter(event.target.value)} />
          <ul className="flex flex-col divide-y rounded-lg border bg-surface">
            {visible.map((tag) => (
              <li key={tag.id} className="flex min-h-12 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{tag.name}</span>
                <Link href={`/app/${workspaceSlug}/updates?tag=${tag.id}`} className="text-xs text-fg-muted tabular-nums hover:text-fg hover:underline">
                  {plural(tag.updateCount)}
                </Link>
                {canManage ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${tag.name}`}>
                        <MoreHorizontal aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem icon={<Pencil aria-hidden />} onSelect={() => setMode({ kind: "rename", tag })}>
                        Rename
                      </DropdownMenuItem>
                      {tags.length > 1 ? (
                        <DropdownMenuItem icon={<GitMerge aria-hidden />} onSelect={() => setMode({ kind: "merge", tag })}>
                          Merge into…
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => setMode({ kind: "delete", tag })}>
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </li>
            ))}
            {visible.length === 0 ? <li className="px-4 py-6 text-center text-sm text-fg-muted">No tags match.</li> : null}
          </ul>
        </>
      )}
      {!canManage && tags.length ? <p className="text-sm text-fg-muted">Viewers cannot change tags.</p> : null}
      {mode?.kind === "rename" ? <RenameDialog workspaceSlug={workspaceSlug} tag={mode.tag} onClose={close} /> : null}
      {mode?.kind === "merge" ? <MergeDialog workspaceSlug={workspaceSlug} tag={mode.tag} tags={tags} onClose={close} /> : null}
      <ConfirmDialog
        open={mode?.kind === "delete"}
        onOpenChange={(open) => !open && close()}
        title={`Delete ${mode?.tag.name ?? "tag"}?`}
        description={mode?.tag.updateCount ? `It is removed from ${plural(mode.tag.updateCount)}. The updates are kept.` : "No updates use this tag."}
        confirmLabel="Delete tag"
        onConfirm={async () => {
          if (!mode) return;
          const result = await deleteTagAction(workspaceSlug, mode.tag.id);
          if (result.ok) toast.success("Tag deleted");
          else toast.error(result.error);
        }}
      />
    </div>
  );
}
