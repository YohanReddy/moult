"use client";

import { Archive, ArchiveRestore, ImagePlus, MoreHorizontal, Package, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ColorPicker } from "@/components/updates/color-picker";
import { uploadImage } from "@/components/uploads/upload-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PlanNotice } from "@/components/app-shell/plan-notice";
import { EmptyState } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import { asPaletteColor, paletteDot, type PaletteColor } from "@/lib/palette";
import { slugify } from "@/lib/slug";
import {
  archiveProductAction,
  createProductAction,
  deleteProductAction,
  setDefaultProductAction,
  updateProductAction,
} from "../../taxonomy-actions";

type Product = {
  id: string;
  name: string;
  slug: string;
  description: string;
  accentColor: string | null;
  visibility: "public" | "hidden";
  isDefault: boolean;
  archived: boolean;
  /** Past the plan's limit: read-only. */
  locked: boolean;
  logoAssetId: string | null;
  logoUrl: string | null;
};

function ProductMark({ product, className }: { product: Pick<Product, "name" | "logoUrl" | "accentColor">; className?: string }) {
  if (product.logoUrl) {
    return <Image src={product.logoUrl} alt="" width={40} height={40} unoptimized className={cn("size-10 rounded-md border object-contain", className)} />;
  }
  return (
    <span aria-hidden className={cn("grid size-10 place-items-center rounded-md border bg-subtle text-sm font-semibold text-fg-muted", className)}>
      {product.accentColor ? <span className={cn("size-3 rounded-full", paletteDot[asPaletteColor(product.accentColor)])} /> : product.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function ProductDialog({
  open,
  onOpenChange,
  workspaceSlug,
  product,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceSlug: string;
  product: Product | null;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(product));
  const [description, setDescription] = useState(product?.description ?? "");
  const [accentColor, setAccentColor] = useState<PaletteColor | null>(product?.accentColor ? asPaletteColor(product.accentColor) : null);
  const [visibility, setVisibility] = useState<"public" | "hidden">(product?.visibility ?? "public");
  const [logo, setLogo] = useState<{ id: string; url: string } | null>(product?.logoAssetId && product.logoUrl ? { id: product.logoAssetId, url: product.logoUrl } : null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    const input = { name, slug, description, accentColor, visibility, logoAssetId: logo?.id ?? null };
    const result = product ? await updateProductAction(workspaceSlug, product.id, input) : await createProductAction(workspaceSlug, input);
    setPending(false);
    if (!result.ok) return setError({ message: result.error, field: result.field });
    toast.success(product ? "Product saved" : "Product created");
    onOpenChange(false);
  };

  const fieldError = (field: string) => (error?.field === field ? <FieldError id={`product-${field}-error`}>{error.message}</FieldError> : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader title={product ? `Edit ${product.name}` : "New product"} description="Every update belongs to one product." />
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <Label htmlFor="product-name">Name</Label>
            <Input
              id="product-name"
              value={name}
              required
              maxLength={60}
              autoFocus
              aria-invalid={error?.field === "name" ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugTouched) setSlug(slugify(event.target.value, 40));
              }}
            />
            {fieldError("name")}
          </Field>
          <Field>
            <Label htmlFor="product-slug">Slug</Label>
            <Input
              id="product-slug"
              value={slug}
              required
              maxLength={60}
              spellCheck={false}
              autoCapitalize="off"
              className="font-mono text-sm"
              aria-invalid={error?.field === "slug" ? true : undefined}
              aria-describedby={error?.field === "slug" ? "product-slug-error" : "product-slug-hint"}
              onChange={(event) => {
                setSlugTouched(true);
                setSlug(event.target.value.toLowerCase());
              }}
            />
            {fieldError("slug") ?? <FieldHint id="product-slug-hint">Used in filters and links. Lowercase letters, numbers and hyphens.</FieldHint>}
          </Field>
          <Field>
            <Label htmlFor="product-description">Description</Label>
            <Textarea id="product-description" rows={2} maxLength={280} value={description} onChange={(event) => setDescription(event.target.value)} />
            {fieldError("description")}
          </Field>
          <Field>
            <Label htmlFor="product-logo">Logo</Label>
            <div className="flex items-center gap-3">
              <ProductMark product={{ name: name || "?", logoUrl: logo?.url ?? null, accentColor }} />
              <label
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-surface px-2.5 text-sm font-medium hover:bg-subtle",
                  "focus-within:ring-2 focus-within:ring-ring",
                  uploading && "pointer-events-none opacity-60",
                )}
              >
                <ImagePlus className="size-4" aria-hidden />
                {uploading ? "Uploading…" : logo ? "Replace" : "Upload"}
                <input
                  id="product-logo"
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="sr-only"
                  aria-describedby="product-logo-hint"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setUploading(true);
                    const result = await uploadImage(workspaceSlug, "logo", file);
                    setUploading(false);
                    if ("error" in result) setError({ message: result.error, field: "logoAssetId" });
                    else {
                      setLogo({ id: result.id, url: result.url });
                      setError(null);
                    }
                  }}
                />
              </label>
              {logo ? (
                <Button variant="ghost" size="sm" onClick={() => setLogo(null)}>
                  <X aria-hidden /> Remove
                </Button>
              ) : null}
            </div>
            {fieldError("logoAssetId") ?? <FieldHint id="product-logo-hint">PNG, JPEG, GIF or WebP, up to 1 MB. A square image works best.</FieldHint>}
          </Field>
          <Field>
            <span id="product-accent-label" className="text-sm font-medium">
              Accent color
            </span>
            <ColorPicker label="Accent color" value={accentColor} onChange={setAccentColor} allowNone />
            <FieldHint>Overrides the workspace accent on this product&apos;s updates.</FieldHint>
          </Field>
          <Field>
            <Label htmlFor="product-visibility">Visibility</Label>
            <Select value={visibility} onValueChange={(value) => setVisibility(value as "public" | "hidden")}>
              <SelectTrigger id="product-visibility" aria-describedby="product-visibility-hint">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="public">Public</SelectItem>
                <SelectItem value="hidden">Hidden</SelectItem>
              </SelectContent>
            </Select>
            <FieldHint id="product-visibility-hint">Updates in a hidden product never appear on the public changelog.</FieldHint>
          </Field>
          {error && !["name", "slug", "description", "logoAssetId"].includes(error.field ?? "") ? <FieldError role="alert">{error.message}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending} disabled={uploading}>
              {product ? "Save product" : "Create product"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProductsManager({ workspaceSlug, canManage, products }: { workspaceSlug: string; canManage: boolean; products: Product[] }) {
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = products.filter((product) => product.archived).length;
  const visible = products.filter((product) => showArchived || !product.archived);

  const act = async (run: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) => {
    const result = await run();
    if (result.ok) toast.success(success);
    else toast.error(result.error);
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">Products</h1>
          <p className="text-sm text-fg-muted">Each update belongs to one product. Readers can filter the changelog by product.</p>
        </div>
        {canManage ? (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus aria-hidden /> New product
          </Button>
        ) : null}
      </div>

      {products.some((product) => product.locked) ? (
        <PlanNotice>Products past your plan’s limit are read-only. Their updates stay on your changelog. To edit one, make it the default, archive another product, or upgrade.</PlanNotice>
      ) : null}

      {visible.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState icon={<Package aria-hidden />} title="No active products" description="Restore an archived product or create a new one." />
        </div>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-surface">
          {visible.map((product) => (
            <li key={product.id} className={cn("flex items-center gap-3 p-4", product.archived && "opacity-70")}>
              <ProductMark product={product} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{product.name}</span>
                  {product.isDefault ? <Badge tone="accent">Default</Badge> : null}
                  {product.visibility === "hidden" ? <Badge tone="outline">Hidden</Badge> : null}
                  {product.archived ? <Badge tone="neutral">Archived</Badge> : null}
                  {product.locked ? <Badge tone="warning">Read-only</Badge> : null}
                </div>
                <span className="truncate font-mono text-xs text-fg-subtle">{product.slug}</span>
                {product.description ? <p className="line-clamp-2 text-sm text-fg-muted">{product.description}</p> : null}
              </div>
              {canManage ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${product.name}`}>
                      <MoreHorizontal aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!product.locked ? (
                      <DropdownMenuItem icon={<Pencil aria-hidden />} onSelect={() => setEditing(product)}>
                        Edit
                      </DropdownMenuItem>
                    ) : null}
                    {!product.isDefault && !product.archived ? (
                      <DropdownMenuItem icon={<Star aria-hidden />} onSelect={() => act(() => setDefaultProductAction(workspaceSlug, product.id), `${product.name} is now the default`)}>
                        Make default
                      </DropdownMenuItem>
                    ) : null}
                    {!product.isDefault ? (
                      <DropdownMenuItem
                        icon={product.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                        onSelect={() =>
                          act(() => archiveProductAction(workspaceSlug, product.id, !product.archived), product.archived ? "Product restored" : "Product archived")
                        }
                      >
                        {product.archived ? "Restore" : "Archive"}
                      </DropdownMenuItem>
                    ) : null}
                    {!product.isDefault ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => setDeleting(product)}>
                          Delete
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {archivedCount ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowArchived((value) => !value)}>
          {showArchived ? "Hide archived" : `Show ${archivedCount} archived`}
        </Button>
      ) : null}
      {!canManage ? <p className="text-sm text-fg-muted">Only admins and the owner can change products.</p> : null}

      {editing ? (
        <ProductDialog
          key={editing === "new" ? "new" : editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          workspaceSlug={workspaceSlug}
          product={editing === "new" ? null : editing}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "product"}?`}
        description="Only a product with no updates can be deleted. To keep its updates, archive it instead."
        confirmLabel="Delete product"
        onConfirm={async () => {
          if (deleting) await act(() => deleteProductAction(workspaceSlug, deleting.id), "Product deleted");
        }}
      />
    </div>
  );
}
