"use client";

import { ExternalLink, FilePlus2, FileText, MoreHorizontal, Pencil, Plus, Search, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate } from "@/lib/format";
import { deleteUpdateAction, newUpdateAction, unpublishAction } from "../../actions";

type Row = {
  id: string;
  title: string;
  slug: string;
  status: "draft" | "in_review" | "scheduled" | "published" | "archived";
  productName: string;
  authorName: string | null;
  hasUnpublishedChanges: boolean;
  date: string;
};

type Filter = "all" | "draft" | "published";

const tabs: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
];

function StatusBadge({ row }: { row: Row }) {
  if (row.status === "published") {
    return row.hasUnpublishedChanges ? (
      <Badge tone="warning" dot>
        Unpublished changes
      </Badge>
    ) : (
      <Badge tone="success" dot>
        Published
      </Badge>
    );
  }
  return <Badge tone="neutral">Draft</Badge>;
}

function NewUpdateButton({ workspaceSlug, label = "New update" }: { workspaceSlug: string; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="primary" loading={pending} onClick={() => start(() => newUpdateAction(workspaceSlug))}>
      <Plus aria-hidden /> {label}
    </Button>
  );
}

function RowMenu({ row, workspaceSlug, siteUrl, canEdit }: { row: Row; workspaceSlug: string; siteUrl: string; canEdit: boolean }) {
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const editHref = `/app/${workspaceSlug}/updates/${row.id}`;

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) => {
    const result = await action();
    if (result.ok) toast.success(success);
    else toast.error(result.error);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.title}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem icon={<Pencil aria-hidden />} onSelect={() => router.push(editHref)}>
            {canEdit ? "Edit" : "Open"}
          </DropdownMenuItem>
          {row.status === "published" ? (
            <DropdownMenuItem
              icon={<ExternalLink aria-hidden />}
              onSelect={() => window.open(`${siteUrl}/${row.slug}`, "_blank", "noreferrer")}
            >
              View live
            </DropdownMenuItem>
          ) : null}
          {canEdit ? (
            <>
              {row.status === "published" ? (
                <DropdownMenuItem icon={<Undo2 aria-hidden />} onSelect={() => setConfirmUnpublish(true)}>
                  Unpublish
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => setConfirmDelete(true)}>
                Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmUnpublish}
        onOpenChange={setConfirmUnpublish}
        title="Unpublish this update?"
        description="It leaves the public changelog and returns to drafts. You can publish it again later."
        confirmLabel="Unpublish"
        onConfirm={() => run(() => unpublishAction(workspaceSlug, row.id), "Update unpublished")}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${row.title}”?`}
        description={
          row.status === "published"
            ? "It leaves the public changelog immediately. The update and its history are deleted and cannot be restored."
            : "The draft and its history are deleted and cannot be restored."
        }
        confirmLabel="Delete update"
        onConfirm={() => run(() => deleteUpdateAction(workspaceSlug, row.id), "Update deleted")}
      />
    </>
  );
}

export function UpdatesTable({
  updates,
  workspaceSlug,
  siteUrl,
  canEdit,
}: {
  updates: Row[];
  workspaceSlug: string;
  siteUrl: string;
  canEdit: boolean;
}) {
  const [tab, setTab] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: updates.length, draft: 0, published: 0 };
    for (const row of updates) if (row.status === "draft" || row.status === "published") result[row.status] += 1;
    return result;
  }, [updates]);

  const visible = updates.filter(
    (row) => (tab === "all" || row.status === tab) && row.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const header = (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Updates</h1>
        <p className="text-sm text-fg-muted">Write and publish what your product ships.</p>
      </div>
      {canEdit && updates.length > 0 ? <NewUpdateButton workspaceSlug={workspaceSlug} /> : null}
    </div>
  );

  if (updates.length === 0) {
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
        {header}
        <div className="rounded-lg border bg-surface">
          <EmptyState
            icon={<FilePlus2 aria-hidden />}
            title="No updates yet"
            description={
              canEdit
                ? "Write your first update. It stays a draft until you publish it."
                : "When your team publishes updates, they show up here."
            }
            action={canEdit ? <NewUpdateButton workspaceSlug={workspaceSlug} label="Write the first update" /> : undefined}
          />
        </div>
      </div>
    );
  }

  const panel =
    visible.length === 0 ? (
      <div className="rounded-lg border bg-surface">
        <EmptyState
          icon={<FileText aria-hidden />}
          title="No updates match"
          description="Try another status, or clear the search."
          action={
            <Button
              size="sm"
              onClick={() => {
                setQuery("");
                setTab("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      </div>
    ) : (
      <>
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Title</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Author</TableHead>
                <TableHead className="text-right">Date</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-md">
                    <Link href={`/app/${workspaceSlug}/updates/${row.id}`} className="block truncate font-medium hover:underline">
                      {row.title}
                    </Link>
                  </TableCell>
                  <TableCell className="text-fg-muted">{row.productName}</TableCell>
                  <TableCell>
                    <StatusBadge row={row} />
                  </TableCell>
                  <TableCell className="text-fg-muted">{row.authorName ?? "Former member"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap text-fg-muted tabular-nums">{formatDate(row.date)}</TableCell>
                  <TableCell>
                    <RowMenu row={row} workspaceSlug={workspaceSlug} siteUrl={siteUrl} canEdit={canEdit} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <ul className="flex flex-col divide-y rounded-lg border bg-surface md:hidden">
          {visible.map((row) => (
            <li key={row.id} className="flex gap-3 p-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Link href={`/app/${workspaceSlug}/updates/${row.id}`} className="text-sm font-medium hover:underline">
                  {row.title}
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                  <StatusBadge row={row} />
                  <span>{row.productName}</span>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">{formatDate(row.date)}</span>
                </div>
              </div>
              <RowMenu row={row} workspaceSlug={workspaceSlug} siteUrl={siteUrl} canEdit={canEdit} />
            </li>
          ))}
        </ul>
      </>
    );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      {header}
      <Tabs value={tab} onValueChange={(value) => setTab(value as Filter)}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <TabsList>
            {tabs.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
                <span className="text-xs text-fg-subtle tabular-nums">{counts[value]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="relative pb-2 sm:w-64">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-fg-subtle" aria-hidden />
            <Input
              type="search"
              aria-label="Search updates"
              placeholder="Search by title"
              className="pl-8"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        {tabs.map(({ value }) => (
          <TabsContent key={value} value={value} forceMount className="flex flex-col gap-5 pt-4 data-[state=inactive]:hidden">
            {value === tab ? panel : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
