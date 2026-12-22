"use client";

import { ExternalLink } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { disconnectGithubAction, followRepositoryAction, unfollowRepositoryAction } from "@/app/(app)/app/developer-actions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Installation = { id: string; installationId: number; accountLogin: string; repositories: { id: number; fullName: string }[]; suspended: boolean };
type Followed = { id: string; installationId: string; repositoryId: number; fullName: string; productId: string; onRelease: boolean; onPullRequest: boolean };
type Product = { id: string; name: string };

function RepositoryDialog({ workspaceSlug, installation, repositories, products, current }: { workspaceSlug: string; installation: Installation; repositories: Installation["repositories"]; products: Product[]; current?: Followed }) {
  const [open, setOpen] = useState(false);
  const [repositoryId, setRepositoryId] = useState(current ? String(current.repositoryId) : "");
  const [productId, setProductId] = useState(current?.productId ?? products[0]?.id ?? "");
  const [onRelease, setOnRelease] = useState(current?.onRelease ?? true);
  const [onPullRequest, setOnPullRequest] = useState(current?.onPullRequest ?? false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!repositoryId) return setError("Choose a repository.");
    setPending(true);
    const result = await followRepositoryAction(workspaceSlug, { installationId: installation.id, repositoryId: Number(repositoryId), productId, onRelease, onPullRequest });
    setPending(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    setOpen(false);
    if (!current) setRepositoryId("");
    toast.success(current ? "Saved." : "Repository added. The next release or merge becomes a draft.");
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={current ? `Edit ${current.fullName}` : undefined} disabled={!current && !repositories.length}>
          {current ? "Edit" : "Add repository"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader title={current ? current.fullName : `Add a repository from ${installation.accountLogin}`} description="Drafts go to the product you choose." />
        <form onSubmit={submit} className="flex flex-col gap-4">
          {current ? null : (
            <Field>
              <Label htmlFor="github-repository">Repository</Label>
              <Select value={repositoryId} onValueChange={setRepositoryId}>
                <SelectTrigger id="github-repository">
                  <SelectValue placeholder="Choose a repository" />
                </SelectTrigger>
                <SelectContent>
                  {repositories.map((repository) => (
                    <SelectItem key={repository.id} value={String(repository.id)}>
                      {repository.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>Missing one? Give the app access to it on GitHub, then refresh the list.</FieldHint>
            </Field>
          )}
          <Field>
            <Label htmlFor="github-product">Product</Label>
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger id="github-product">
                <SelectValue placeholder="Choose a product" />
              </SelectTrigger>
              <SelectContent>
                {products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 text-sm font-medium">Create a draft when</legend>
            <div className="flex items-center gap-2.5">
              <Checkbox id="github-release" checked={onRelease} onCheckedChange={(on) => setOnRelease(on === true)} />
              <label htmlFor="github-release" className="text-sm">
                A release is published
              </label>
            </div>
            <div className="flex items-center gap-2.5">
              <Checkbox id="github-pull" checked={onPullRequest} onCheckedChange={(on) => setOnPullRequest(on === true)} />
              <label htmlFor="github-pull" className="text-sm">
                A pull request is merged into the default branch
              </label>
            </div>
          </fieldset>
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="submit" variant="primary" loading={pending}>
              {current ? "Save" : "Add repository"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function GithubManager({ workspaceSlug, refreshHref, installations, followed, products }: { workspaceSlug: string; refreshHref: string | null; installations: Installation[]; followed: Followed[]; products: Product[] }) {
  return (
    <div className="flex flex-col gap-4">
      {installations.map((installation) => {
        const mine = followed.filter((row) => row.installationId === installation.id);
        const free = installation.repositories.filter((repository) => !mine.some((row) => row.repositoryId === repository.id));
        return (
          <Card key={installation.id}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">{installation.accountLogin}</h2>
                {installation.suspended ? <Badge tone="warning">Suspended on GitHub</Badge> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RepositoryDialog workspaceSlug={workspaceSlug} installation={installation} repositories={free} products={products} />
                {refreshHref ? (
                  <a href={refreshHref} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                    Refresh list
                  </a>
                ) : null}
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="sm" aria-label={`Disconnect ${installation.accountLogin}`}>
                      Disconnect
                    </Button>
                  }
                  title={`Disconnect ${installation.accountLogin}?`}
                  description="Moult stops creating drafts from its repositories. Existing drafts stay. To take away the app's access as well, uninstall it in your GitHub settings."
                  confirmLabel="Disconnect"
                  onConfirm={async () => {
                    const result = await disconnectGithubAction(workspaceSlug, installation.id);
                    if (result.ok) toast.success(`${installation.accountLogin} is disconnected.`);
                    else toast.error(result.error);
                  }}
                />
              </div>
            </div>
            {mine.length ? (
              <ul className="flex flex-col divide-y border-t">
                {mine.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <a href={`https://github.com/${row.fullName}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium break-all hover:underline">
                        {row.fullName} <ExternalLink className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                      </a>
                      <span className="text-xs text-fg-muted">
                        {[row.onRelease ? "Releases" : null, row.onPullRequest ? "Merged pull requests" : null].filter(Boolean).join(" and ")} → {products.find((product) => product.id === row.productId)?.name ?? "Archived product"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <RepositoryDialog workspaceSlug={workspaceSlug} installation={installation} repositories={[]} products={products} current={row} />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${row.fullName}`}
                        onClick={async () => {
                          const result = await unfollowRepositoryAction(workspaceSlug, row.id);
                          if (result.ok) toast.success(`${row.fullName} no longer creates drafts.`);
                          else toast.error(result.error);
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t px-4 py-3 text-sm text-fg-muted">No repositories yet. Add one to start getting drafts.</p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
