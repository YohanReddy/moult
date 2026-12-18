"use client";

import { Library, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { createCollectionAction } from "../../taxonomy-actions";
import { CollectionForm } from "./collection-form";

type Collection = { id: string; name: string; slug: string; description: string; updateCount: number };

export function CollectionsList({ workspaceSlug, canManage, collections }: { workspaceSlug: string; canManage: boolean; collections: Collection[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const base = `/app/${workspaceSlug}/collections`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">Collections</h1>
          <p className="text-sm text-fg-muted">Group updates in the order you choose, such as a launch week or a migration guide.</p>
        </div>
        {canManage ? (
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden /> New collection
          </Button>
        ) : null}
      </div>
      {collections.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState
            icon={<Library aria-hidden />}
            title="No collections yet"
            description="A collection is an ordered set of updates. Collections are visible in the dashboard only for now."
            action={canManage ? <Button onClick={() => setCreating(true)}>Create a collection</Button> : undefined}
          />
        </div>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-surface">
          {collections.map((collection) => (
            <li key={collection.id}>
              <Link href={`${base}/${collection.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{collection.name}</span>
                  {collection.description ? <span className="truncate text-sm text-fg-muted">{collection.description}</span> : null}
                </div>
                <span className="text-xs text-fg-subtle tabular-nums">
                  {collection.updateCount} {collection.updateCount === 1 ? "update" : "updates"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader title="New collection" description="You can add updates and order them next." />
          <CollectionForm
            initial={null}
            submitLabel="Create collection"
            onCancel={() => setCreating(false)}
            onSubmit={async (values) => {
              const result = await createCollectionAction(workspaceSlug, values);
              if (!result.ok) return { message: result.error, field: result.field };
              toast.success("Collection created");
              router.push(`${base}/${result.data}`);
              return null;
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
