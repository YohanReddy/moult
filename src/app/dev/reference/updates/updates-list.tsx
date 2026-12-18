"use client";

import { Archive, Copy, FileText, MoreHorizontal, Pencil, Plus, Search, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, statusMeta, updates, type ReferenceUpdate, type UpdateStatus } from "../fixtures";

const tabs: { value: "all" | UpdateStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "in_review", label: "In review" },
  { value: "scheduled", label: "Scheduled" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

function StatusBadge({ update }: { update: ReferenceUpdate }) {
  const meta = statusMeta[update.status];
  return (
    <Badge tone={meta.tone} dot={update.status !== "draft" && update.status !== "archived"}>
      {meta.label}
    </Badge>
  );
}

function RowMenu({ update }: { update: ReferenceUpdate }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${update.title}`}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem icon={<Pencil aria-hidden />}>Edit</DropdownMenuItem>
        <DropdownMenuItem icon={<Copy aria-hidden />} onSelect={() => toast.success("Duplicated as draft")}>
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Archive aria-hidden />} onSelect={() => toast("Archived")}>
          Archive
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => toast("Moved to trash")}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UpdatesList() {
  const [tab, setTab] = useState<"all" | UpdateStatus>("all");
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: updates.length };
    for (const update of updates) result[update.status] = (result[update.status] ?? 0) + 1;
    return result;
  }, []);

  const visible = updates.filter(
    (update) =>
      (tab === "all" || update.status === tab) &&
      (product === "all" || update.product === product) &&
      update.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const visibleSlugs = visible.map((update) => update.slug);
  const selectedVisible = selected.filter((slug) => visibleSlugs.includes(slug));
  const headerChecked =
    visible.length > 0 && selectedVisible.length === visible.length ? true : selectedVisible.length > 0 ? "indeterminate" : false;

  const toggle = (slug: string, on: boolean) =>
    setSelected((current) => (on ? [...current, slug] : current.filter((value) => value !== slug)));

  const clearFilters = () => {
    setQuery("");
    setProduct("all");
    setTab("all");
  };

  const panel = (
    <>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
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
        <Select value={product} onValueChange={setProduct}>
          <SelectTrigger className="sm:w-40" aria-label="Filter by product">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All products</SelectItem>
            <SelectItem value="Platform">Platform</SelectItem>
            <SelectItem value="CLI">CLI</SelectItem>
            <SelectItem value="API">API</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {selected.length > 0 ? (
        <div
          role="region"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-2 rounded-lg border bg-surface py-1.5 pr-1.5 pl-3"
        >
          <span className="text-sm font-medium tabular-nums">{selected.length} selected</span>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => toast.success(`${selected.length} updates published`)}>
              <Send aria-hidden /> Publish
            </Button>
            <Button size="sm" variant="ghost" onClick={() => toast(`${selected.length} updates archived`)}>
              <Archive aria-hidden /> Archive
            </Button>
            <ConfirmDialog
              trigger={
                <Button size="sm" variant="ghost" className="text-danger-text hover:bg-danger-subtle hover:text-danger-text">
                  <Trash2 aria-hidden /> Delete
                </Button>
              }
              title={`Delete ${selected.length} ${selected.length === 1 ? "update" : "updates"}?`}
              description="They move to trash and leave the public site immediately. You can restore them for 30 days."
              confirmLabel={`Delete ${selected.length === 1 ? "update" : "updates"}`}
              onConfirm={() => {
                toast(`${selected.length} moved to trash`);
                setSelected([]);
              }}
            />
            <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={() => setSelected([])}>
              <X aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState
            icon={<FileText aria-hidden />}
            title="No updates match"
            description="Try another status or product, or clear the search."
            action={
              <Button size="sm" onClick={clearFilters}>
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
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all visible updates"
                      checked={headerChecked}
                      onCheckedChange={(value) =>
                        setSelected((current) =>
                          value === true
                            ? Array.from(new Set([...current, ...visibleSlugs]))
                            : current.filter((slug) => !visibleSlugs.includes(slug)),
                        )
                      }
                    />
                  </TableHead>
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
                {visible.map((update) => {
                  const isSelected = selected.includes(update.slug);
                  return (
                    <TableRow key={update.slug} data-selected={isSelected}>
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${update.title}`}
                          checked={isSelected}
                          onCheckedChange={(value) => toggle(update.slug, value === true)}
                        />
                      </TableCell>
                      <TableCell className="max-w-md">
                        <div className="flex min-w-0 items-center gap-2">
                          {update.status === "published" ? (
                            <Link href={`/dev/reference/site/${update.slug}`} className="truncate font-medium hover:underline">
                              {update.title}
                            </Link>
                          ) : (
                            <span className="truncate font-medium">{update.title}</span>
                          )}
                          {update.version ? <Badge tone="outline">v{update.version}</Badge> : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-fg-muted">
                        {update.product} · {update.category}
                      </TableCell>
                      <TableCell>
                        <StatusBadge update={update} />
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2 text-fg-muted">
                          <span aria-hidden className="grid size-5 place-items-center rounded-full bg-muted text-xs font-medium text-fg-muted">
                            {initials(update.author)[0]}
                          </span>
                          {update.author}
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap text-fg-muted tabular-nums">
                        {formatDate(update.date)}
                      </TableCell>
                      <TableCell>
                        <RowMenu update={update} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <ul className="flex flex-col divide-y rounded-lg border bg-surface md:hidden">
            {visible.map((update) => {
              const isSelected = selected.includes(update.slug);
              return (
                <li key={update.slug} data-selected={isSelected} className="flex gap-3 p-3 data-[selected=true]:bg-accent-subtle">
                  <Checkbox
                    className="mt-0.5"
                    aria-label={`Select ${update.title}`}
                    checked={isSelected}
                    onCheckedChange={(value) => toggle(update.slug, value === true)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-sm font-medium">{update.title}</span>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      <StatusBadge update={update} />
                      <span>{update.product}</span>
                      <span aria-hidden>·</span>
                      <span className="tabular-nums">{formatDate(update.date)}</span>
                    </div>
                  </div>
                  <RowMenu update={update} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">Updates</h1>
          <p className="text-sm text-fg-muted">Write, review and publish what your product ships.</p>
        </div>
        <Button variant="primary">
          <Plus aria-hidden /> <span className="hidden sm:inline">New update</span>
          <span className="sm:hidden">New</span>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
        <TabsList className="overflow-x-auto">
          {tabs.map(({ value, label }) => (
            <TabsTrigger key={value} value={value}>
              {label}
              <span className="text-xs text-fg-subtle tabular-nums">{counts[value] ?? 0}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map(({ value }) => (
          <TabsContent key={value} value={value} forceMount className="flex flex-col gap-5 pt-5 data-[state=inactive]:hidden">
            {value === tab ? panel : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
