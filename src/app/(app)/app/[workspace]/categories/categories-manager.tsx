"use client";

import { Pencil, Plus, Shapes, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { CategoryLabel } from "@/components/updates/category-badge";
import { ColorPicker } from "@/components/updates/color-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Field, FieldError, Input, Label } from "@/components/ui/field";
import { SortableList } from "@/components/ui/sortable-list";
import { asPaletteColor, type PaletteColor } from "@/lib/palette";
import { createCategoryAction, deleteCategoryAction, reorderCategoriesAction, updateCategoryAction } from "../../taxonomy-actions";

type Category = { id: string; name: string; color: string; builtIn: boolean; updateCount: number };

function CategoryDialog({
  workspaceSlug,
  category,
  onOpenChange,
}: {
  workspaceSlug: string;
  category: Category | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState<PaletteColor>(asPaletteColor(category?.color ?? "gray"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = category
      ? await updateCategoryAction(workspaceSlug, category.id, { name, color })
      : await createCategoryAction(workspaceSlug, { name, color });
    setPending(false);
    if (!result.ok) return setError(result.error);
    toast.success(category ? "Category saved" : "Category created");
    onOpenChange(false);
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader
          title={category ? `Edit ${category.name}` : "New category"}
          description={category?.builtIn ? "Built-in categories can be renamed and recolored." : "Readers can filter the changelog by category."}
        />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <Label htmlFor="category-name">Name</Label>
            <Input
              id="category-name"
              value={name}
              required
              maxLength={40}
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "category-error" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
            {error ? <FieldError id="category-error">{error}</FieldError> : null}
          </Field>
          <Field>
            <span className="text-sm font-medium">Color</span>
            <ColorPicker label="Color" value={color} onChange={(value) => value && setColor(value)} />
          </Field>
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            Preview: <CategoryLabel name={name || "Category"} color={color} className="text-fg" />
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {category ? "Save category" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CategoriesManager({ workspaceSlug, canManage, categories }: { workspaceSlug: string; canManage: boolean; categories: Category[] }) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const byId = new Map(categories.map((category) => [category.id, category]));
  // The local order wins while a reorder is saving; the server's order after.
  const items = order ? order.map((id) => byId.get(id)).filter((item): item is Category => Boolean(item)) : categories;

  const reorder = async (ids: string[]) => {
    setOrder(ids);
    const result = await reorderCategoriesAction(workspaceSlug, ids);
    setOrder(null);
    if (!result.ok) toast.error(result.error);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">Categories</h1>
          <p className="text-sm text-fg-muted">Each update can have one category. The order here is the order readers see.</p>
        </div>
        {canManage ? (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus aria-hidden /> New category
          </Button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState icon={<Shapes aria-hidden />} title="No categories" description="Create a category to group updates." />
        </div>
      ) : (
        <div className="rounded-lg border bg-surface p-2">
          <SortableList
            items={items}
            label="Categories"
            itemLabel={(item) => item.name}
            disabled={!canManage}
            onReorder={reorder}
            renderItem={(category) => (
              <div className="flex min-h-11 items-center gap-3 rounded-md px-2">
                <CategoryLabel name={category.name} color={category.color} className="min-w-0 flex-1 truncate text-sm font-medium" />
                {category.builtIn ? <Badge tone="outline" className="hidden sm:inline-flex">Built in</Badge> : null}
                <span className="w-20 text-right text-xs text-fg-subtle tabular-nums">
                  {category.updateCount} {category.updateCount === 1 ? "update" : "updates"}
                </span>
                {canManage ? (
                  <div className="flex gap-0.5">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${category.name}`} onClick={() => setEditing(category)}>
                      <Pencil aria-hidden />
                    </Button>
                    {category.builtIn ? null : (
                      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${category.name}`} onClick={() => setDeleting(category)}>
                        <Trash2 aria-hidden />
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          />
        </div>
      )}
      {!canManage ? <p className="text-sm text-fg-muted">Only admins and the owner can change categories.</p> : null}
      {editing ? (
        <CategoryDialog
          key={editing === "new" ? "new" : editing.id}
          workspaceSlug={workspaceSlug}
          category={editing === "new" ? null : editing}
          onOpenChange={(open) => !open && setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "category"}?`}
        description={
          deleting?.updateCount
            ? `${deleting.updateCount} ${deleting.updateCount === 1 ? "update loses" : "updates lose"} this category. The updates themselves are kept.`
            : "No updates use this category."
        }
        confirmLabel="Delete category"
        onConfirm={async () => {
          if (!deleting) return;
          const result = await deleteCategoryAction(workspaceSlug, deleting.id);
          if (result.ok) toast.success("Category deleted");
          else toast.error(result.error);
        }}
      />
    </div>
  );
}
