"use client";

import {
  Archive,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronRight,
  FilePlus2,
  FileText,
  FolderInput,
  ListFilter,
  Plus,
  Search,
  Sparkles,
  Tag,
  Tags,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { SuggestionDialog, useSuggestion } from "@/components/ai/suggestion";
import { CategoryLabel } from "@/components/updates/category-badge";
import { StatusBadge } from "@/components/updates/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogClose } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { buttonClasses } from "@/components/ui/button";
import type { UpdateStatus } from "@/lib/workflow";
import { MAX_DIGEST } from "@/lib/ai";
import { draftFromSuggestionAction } from "../../ai-actions";
import { bulkAction, newUpdateAction } from "../../update-actions";

type Row = {
  id: string;
  title: string;
  slug: string;
  status: UpdateStatus;
  version: string | null;
  trashed: boolean;
  productId: string;
  productName: string;
  categoryName: string | null;
  categoryColor: string | null;
  tags: string[];
  authorName: string | null;
  hasUnpublishedChanges: boolean;
  date: string;
};

type Option = { id: string; name: string };
type Query = Partial<Record<"view" | "product" | "category" | "tag" | "author" | "from" | "to" | "q" | "sort" | "dir" | "cursor", string>>;
type View = UpdateStatus | "all" | "trash";

type BulkOp =
  | { type: "archive" | "restore" | "trash" | "untrash" }
  | { type: "set_product"; productId: string }
  | { type: "set_category"; categoryId: string | null }
  | { type: "add_tag" | "remove_tag"; tagId: string };

const VIEWS: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "in_review", label: "In review" },
  { value: "scheduled", label: "Scheduled" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
  { value: "trash", label: "Trash" },
];

const SORTS = [
  { value: "updated", label: "Last edited" },
  { value: "date", label: "Release date" },
  { value: "title", label: "Title" },
] as const;

const ANY = "any";
/** Tags shown beside a title in the table; the rest are counted. */
const TAGS_SHOWN = 2;
const FILTER_KEYS = ["product", "category", "tag", "author", "from", "to", "q"] as const;

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function overlayOpen() {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'));
}

function NewUpdateButton({ workspaceSlug, label = "New update" }: { workspaceSlug: string; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="primary" loading={pending} onClick={() => start(() => newUpdateAction(workspaceSlug))}>
      <Plus aria-hidden /> {label}
    </Button>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
  anyLabel,
}: {
  label: string;
  value: string | undefined;
  options: Option[];
  onChange: (value: string | undefined) => void;
  anyLabel: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="w-20 shrink-0 text-sm text-fg-muted">
        {label}
      </span>
      <Select value={value ?? ANY} onValueChange={(next) => onChange(next === ANY ? undefined : next)}>
        <SelectTrigger aria-label={label}>
          <SelectValue>{options.find((option) => option.id === value)?.name ?? anyLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{anyLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type Failure = { title: string; error: string };

function applyOptimistic(rows: Row[], { ids, op, lookups }: { ids: Set<string>; op: BulkOp; lookups: Lookups }): Row[] {
  if (op.type === "trash" || op.type === "untrash") return rows.filter((row) => !ids.has(row.id));
  return rows.map((row) => {
    if (!ids.has(row.id)) return row;
    switch (op.type) {
      case "archive":
        return { ...row, status: "archived" };
      case "restore":
        return row.status === "archived" ? { ...row, status: "draft" } : row;
      case "set_product":
        return { ...row, productId: op.productId, productName: lookups.product.get(op.productId) ?? row.productName };
      case "set_category": {
        const category = op.categoryId ? lookups.category.get(op.categoryId) : null;
        return { ...row, categoryName: category?.name ?? null, categoryColor: category?.color ?? null };
      }
      case "add_tag": {
        const name = lookups.tag.get(op.tagId);
        return name && !row.tags.includes(name) ? { ...row, tags: [...row.tags, name].sort() } : row;
      }
      case "remove_tag":
        return { ...row, tags: row.tags.filter((tag) => tag !== lookups.tag.get(op.tagId)) };
      default:
        return row;
    }
  });
}

type Lookups = { product: Map<string, string>; category: Map<string, { name: string; color: string }>; tag: Map<string, string> };

export function UpdatesList({
  items,
  counts,
  nextCursor,
  query,
  workspaceSlug,
  canEdit,
  canUseAi,
  products,
  allProducts,
  categories,
  tags,
  authors,
}: {
  items: Row[];
  counts: Record<View, number>;
  nextCursor: string | null;
  query: Query;
  workspaceSlug: string;
  canEdit: boolean;
  canUseAi: boolean;
  products: Option[];
  allProducts: Option[];
  categories: (Option & { color: string })[];
  tags: Option[];
  authors: Option[];
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [, startBulk] = useTransition();
  const view: View = (VIEWS.find((item) => item.value === query.view)?.value ?? "all") as View;
  const base = `/app/${workspaceSlug}/updates`;

  const lookups = useMemo<Lookups>(
    () => ({
      product: new Map(allProducts.map((p) => [p.id, p.name])),
      category: new Map(categories.map((c) => [c.id, { name: c.name, color: c.color }])),
      tag: new Map(tags.map((t) => [t.id, t.name])),
    }),
    [allProducts, categories, tags],
  );
  const [rows, applyBulk] = useOptimistic(items, applyOptimistic);

  /* ---------------------------------------------------------------- URL state */

  const hrefWith = (patch: Query) => {
    const next = new URLSearchParams();
    const merged: Query = { ...query, ...patch };
    // Any change other than paging starts from the first page.
    if (!("cursor" in patch)) delete merged.cursor;
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    const search = next.toString();
    return search ? `${base}?${search}` : base;
  };
  const navigate = (patch: Query) => startNavigation(() => router.replace(hrefWith(patch), { scroll: false }));
  const filtered = FILTER_KEYS.some((key) => query[key]);

  const [search, setSearch] = useState(query.q ?? "");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if ((query.q ?? "") === search.trim()) return;
    const timer = setTimeout(() => navigate({ q: search.trim() || undefined }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate is recreated each render; the debounce keys on the text only.
  }, [search]);

  /* ---------------------------------------------------------------- Selection and keyboard */

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const ai = useSuggestion(workspaceSlug);
  const [active, setActive] = useState(-1);
  const visibleSelected = rows.filter((row) => selected.has(row.id));
  const allSelected = rows.length > 0 && visibleSelected.length === rows.length;

  // A new page or filter clears the selection and the keyboard position.
  const [shownItems, setShownItems] = useState(items);
  if (shownItems !== items) {
    setShownItems(items);
    setSelected(new Set());
    setActive(-1);
  }

  const toggle = (id: string, value?: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (value ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const focusRow = (index: number) => {
    const targets = document.querySelectorAll<HTMLElement>(`[data-row-index="${index}"]`);
    for (const target of targets) {
      if (target.offsetParent !== null) {
        target.focus();
        target.scrollIntoView({ block: "nearest" });
        return;
      }
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || overlayOpen()) return;
      if (event.key === "/" && !isTyping(event.target)) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (isTyping(event.target) || rows.length === 0) return;
      if (event.key === "j" || event.key === "k") {
        event.preventDefault();
        const next = event.key === "j" ? Math.min(rows.length - 1, active + 1) : Math.max(0, active - 1);
        setActive(next);
        focusRow(next);
      } else if (event.key === "x" && active >= 0 && canEdit) {
        event.preventDefault();
        toggle(rows[active].id);
      } else if (event.key === "Enter" && active >= 0 && !(event.target instanceof HTMLAnchorElement)) {
        event.preventDefault();
        router.push(`${base}/${rows[active].id}`);
      } else if (event.key === "Escape" && selected.size) {
        setSelected(new Set());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /* ---------------------------------------------------------------- Bulk actions */

  const [report, setReport] = useState<{ done: number; failures: Failure[] } | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);

  const runBulk = (op: BulkOp, verb: string) => {
    const ids = visibleSelected.map((row) => row.id);
    if (!ids.length) return;
    const titles = new Map(visibleSelected.map((row) => [row.id, row.title]));
    return new Promise<void>((resolve) => {
      startBulk(async () => {
        applyBulk({ ids: new Set(ids), op, lookups });
        const result = await bulkAction(workspaceSlug, { ids, op });
        resolve();
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setSelected(new Set());
        const failures = result.data.filter((item) => !item.ok).map((item) => ({ title: titles.get(item.id) ?? "Update", error: item.ok ? "" : item.error }));
        const done = result.data.length - failures.length;
        if (failures.length) setReport({ done, failures });
        else toast.success(`${verb} ${done} ${done === 1 ? "update" : "updates"}`);
      });
    });
  };

  /* ---------------------------------------------------------------- Rendering */

  const header = (
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-lg font-semibold tracking-tight">Updates</h1>
      {canEdit && counts.all + counts.trash > 0 ? <NewUpdateButton workspaceSlug={workspaceSlug} /> : null}
    </div>
  );

  if (counts.all + counts.trash === 0) {
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
        {header}
        <div className="rounded-lg border bg-surface">
          <EmptyState
            icon={<FilePlus2 aria-hidden />}
            title="No updates yet"
            description={canEdit ? "Write your first update. It stays a draft until you publish it." : "When your team publishes updates, they show up here."}
            action={canEdit ? <NewUpdateButton workspaceSlug={workspaceSlug} label="Write the first update" /> : undefined}
          />
        </div>
      </div>
    );
  }

  const sortLabel = SORTS.find((item) => item.value === (query.sort ?? "updated"))?.label ?? "Last edited";
  const dir = query.dir === "asc" ? "asc" : "desc";
  const directions = query.sort === "title" ? { desc: "Z to A", asc: "A to Z" } : { desc: "Newest first", asc: "Oldest first" };

  const nameOf = (options: Option[], id: string) => options.find((option) => option.id === id)?.name ?? "Unknown";
  const chips: { label: string; clear: Query }[] = [
    ...(query.product ? [{ label: `Product: ${nameOf(allProducts, query.product)}`, clear: { product: undefined } }] : []),
    ...(query.category ? [{ label: `Category: ${nameOf(categories, query.category)}`, clear: { category: undefined } }] : []),
    ...(query.tag ? [{ label: `Tag: ${nameOf(tags, query.tag)}`, clear: { tag: undefined } }] : []),
    ...(query.author ? [{ label: `Author: ${nameOf(authors, query.author)}`, clear: { author: undefined } }] : []),
    ...(query.from ? [{ label: `From ${formatDate(query.from)}`, clear: { from: undefined } }] : []),
    ...(query.to ? [{ label: `To ${formatDate(query.to)}`, clear: { to: undefined } }] : []),
  ];

  const statusNav = (
    <nav aria-label="Status" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-0.5">
        {VIEWS.map((item) => (
          <li key={item.value}>
            <Link
              href={hrefWith({ view: item.value === "all" ? undefined : item.value })}
              aria-current={item.value === view ? "page" : undefined}
              scroll={false}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-fg-muted transition-colors hover:bg-subtle hover:text-fg",
                "focus-visible:-outline-offset-2 aria-[current=page]:bg-muted aria-[current=page]:text-fg",
              )}
            >
              {item.label}
              <span className="font-normal text-fg-muted tabular-nums">{counts[item.value]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );

  const controls = (
    <div className="flex min-w-0 flex-1 items-center gap-2 lg:justify-end">
      <div className="relative min-w-0 flex-1 lg:max-w-56">
        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-fg-subtle" aria-hidden />
        <Input
          ref={searchRef}
          type="search"
          aria-label="Search title, summary and content"
          placeholder="Search updates"
          className="pr-8 pl-8"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search ? null : <Kbd className="pointer-events-none absolute top-1.5 right-2 hidden sm:inline-flex">/</Kbd>}
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button aria-label={chips.length ? `Filter, ${chips.length} active` : "Filter"}>
            <ListFilter aria-hidden />
            <span className="hidden sm:inline">Filter</span>
            {chips.length ? <span className="tabular-nums text-accent-text">{chips.length}</span> : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Filter updates" className="flex flex-col gap-2">
          <FilterSelect label="Product" anyLabel="All products" value={query.product} options={allProducts} onChange={(product) => navigate({ product })} />
          <FilterSelect label="Category" anyLabel="All categories" value={query.category} options={categories} onChange={(category) => navigate({ category })} />
          <FilterSelect label="Tag" anyLabel="All tags" value={query.tag} options={tags} onChange={(tag) => navigate({ tag })} />
          <FilterSelect label="Author" anyLabel="All authors" value={query.author} options={authors} onChange={(author) => navigate({ author })} />
          <div className="flex items-center gap-3">
            <Label htmlFor="filter-from" className="w-20 shrink-0 font-normal text-fg-muted">
              From
            </Label>
            <Input id="filter-from" type="date" value={query.from ?? ""} max={query.to} onChange={(event) => navigate({ from: event.target.value || undefined })} />
          </div>
          <div className="flex items-center gap-3">
            <Label htmlFor="filter-to" className="w-20 shrink-0 font-normal text-fg-muted">
              To
            </Label>
            <Input id="filter-to" type="date" value={query.to ?? ""} min={query.from} onChange={(event) => navigate({ to: event.target.value || undefined })} />
          </div>
        </PopoverContent>
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label={`Sort: ${sortLabel}, ${directions[dir]}`}>
            {dir === "asc" ? <ArrowUpNarrowWide aria-hidden /> : <ArrowDownWideNarrow aria-hidden />}
            <span className="hidden sm:inline">{sortLabel}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={query.sort ?? "updated"} onValueChange={(sort) => navigate({ sort: sort === "updated" ? undefined : sort })}>
            {SORTS.map((item) => (
              <DropdownMenuRadioItem key={item.value} value={item.value}>
                {item.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={dir} onValueChange={(next) => navigate({ dir: next === "asc" ? "asc" : undefined })}>
            {(["desc", "asc"] as const).map((value) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {directions[value]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const activeFilters = filtered ? (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <span key={chip.label} className="inline-flex h-7 items-center gap-1 rounded-md border bg-surface pr-1 pl-2.5 text-xs text-fg-muted">
          {chip.label}
          <button
            type="button"
            aria-label={`Remove filter ${chip.label}`}
            onClick={() => navigate(chip.clear)}
            className="grid size-6 place-items-center rounded-sm text-fg-subtle hover:bg-subtle hover:text-fg"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </span>
      ))}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setSearch("");
          navigate(Object.fromEntries(FILTER_KEYS.map((key) => [key, undefined])));
        }}
      >
        Clear filters
      </Button>
    </div>
  ) : null;

  const writeDigest = () =>
    ai.open({
      title: "Write a digest",
      request: { feature: "digest", updateIds: visibleSelected.map((row) => row.id) },
      before: {},
      actions: [
        {
          label: "Create a draft",
          run: async (generationId, { title, summary, content }) => {
            if (!title || !content) return "A draft needs a title and content.";
            const result = await draftFromSuggestionAction(workspaceSlug, { generationId, title, summary, contentMdx: content });
            if (!result.ok) return result.error;
            router.push(result.data);
            return null;
          },
        },
      ],
    });

  const bulkBar =
    canEdit && visibleSelected.length > 0 ? (
      <div role="toolbar" aria-label="Bulk actions" className="flex flex-wrap items-center gap-1 rounded-md border bg-surface px-2 py-1.5">
        <span className="px-1 text-sm font-medium tabular-nums" aria-live="polite">
          {visibleSelected.length} selected
        </span>
        <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        {view === "trash" ? (
          <Button variant="ghost" size="sm" onClick={() => runBulk({ type: "untrash" }, "Restored")}>
            <Undo2 aria-hidden /> Restore from trash
          </Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={() => runBulk({ type: "archive" }, "Archived")}>
              <Archive aria-hidden /> Archive
            </Button>
            {canUseAi && visibleSelected.length > 1 && visibleSelected.length <= MAX_DIGEST ? (
              <Button variant="ghost" size="sm" onClick={writeDigest}>
                <Sparkles aria-hidden /> Write a digest
              </Button>
            ) : null}
            {visibleSelected.some((row) => row.status === "archived") ? (
              <Button variant="ghost" size="sm" onClick={() => runBulk({ type: "restore" }, "Restored")}>
                <Undo2 aria-hidden /> Restore to draft
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <FolderInput aria-hidden /> Product
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Move to product</DropdownMenuLabel>
                {products.map((product) => (
                  <DropdownMenuItem key={product.id} onSelect={() => runBulk({ type: "set_product", productId: product.id }, "Moved")}>
                    {product.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <Tag aria-hidden /> Category
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Set category</DropdownMenuLabel>
                {categories.map((category) => (
                  <DropdownMenuItem key={category.id} onSelect={() => runBulk({ type: "set_category", categoryId: category.id }, "Updated")}>
                    <CategoryLabel name={category.name} color={category.color} />
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => runBulk({ type: "set_category", categoryId: null }, "Updated")}>No category</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {tags.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Tags aria-hidden /> Tags
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-80 overflow-y-auto">
                  <DropdownMenuLabel>Add tag</DropdownMenuLabel>
                  {tags.map((tag) => (
                    <DropdownMenuItem key={`add-${tag.id}`} onSelect={() => runBulk({ type: "add_tag", tagId: tag.id }, "Tagged")}>
                      {tag.name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuLabel>Remove tag</DropdownMenuLabel>
                  {tags.map((tag) => (
                    <DropdownMenuItem key={`remove-${tag.id}`} onSelect={() => runBulk({ type: "remove_tag", tagId: tag.id }, "Untagged")}>
                      {tag.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button variant="ghost" size="sm" className="text-danger-text" onClick={() => setConfirmTrash(true)}>
              <Trash2 aria-hidden /> Move to trash
            </Button>
          </>
        )}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSelected(new Set())}>
          Clear selection
        </Button>
      </div>
    ) : null;

  const rowHref = (row: Row) => `${base}/${row.id}`;
  const meta = (row: Row) => (
    <>
      {row.categoryName && row.categoryColor ? <CategoryLabel name={row.categoryName} color={row.categoryColor} /> : null}
      {row.version ? <span className="font-mono text-xs">{row.version}</span> : null}
      {row.tags.map((tag) => (
        <span key={tag} className="rounded-xs bg-muted px-1 text-xs">
          {tag}
        </span>
      ))}
    </>
  );

  const table =
    rows.length === 0 ? (
      <div className="rounded-lg border bg-surface">
        <EmptyState
          icon={<FileText aria-hidden />}
          title={view === "trash" && !filtered ? "Trash is empty" : "No updates match"}
          description={
            view === "trash" && !filtered
              ? "Updates you move to trash stay here for 30 days, then they are deleted for good."
              : "Try another view, or clear the filters."
          }
          action={
            filtered || view !== "all" ? (
              <Link href={base} className={buttonClasses({ size: "sm" })}>
                Show all updates
              </Link>
            ) : undefined
          }
        />
      </div>
    ) : (
      <>
        <div className="hidden overflow-hidden rounded-lg border bg-surface md:block">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Updates. Press j and k to move between rows, x to select, Enter to open.
            </caption>
            <thead className="border-b bg-subtle text-left text-xs text-fg-muted">
              <tr>
                {canEdit ? (
                  <th scope="col" className="w-10 py-2 pl-3">
                    <Checkbox
                      aria-label={allSelected ? "Deselect all on this page" : "Select all on this page"}
                      checked={allSelected ? true : visibleSelected.length ? "indeterminate" : false}
                      onCheckedChange={(value) => setSelected(value === true ? new Set(rows.map((row) => row.id)) : new Set())}
                    />
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2 font-medium">
                  Title
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Product
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium xl:table-cell">
                  Category
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Author
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Date
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row, index) => (
                <tr
                  key={row.id}
                  aria-selected={canEdit ? selected.has(row.id) : undefined}
                  className={cn(
                    "transition-colors hover:bg-subtle",
                    selected.has(row.id) && "bg-accent-subtle/50 hover:bg-accent-subtle/70",
                    index === active && "outline-2 -outline-offset-2 outline-ring",
                  )}
                >
                  {canEdit ? (
                    <td className="pl-3">
                      <Checkbox aria-label={`Select ${row.title}`} checked={selected.has(row.id)} onCheckedChange={(value) => toggle(row.id, value === true)} />
                    </td>
                  ) : null}
                  <td className="h-11 w-full max-w-0 px-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Link
                        href={rowHref(row)}
                        data-row-index={index}
                        onFocus={() => setActive(index)}
                        className="truncate font-medium outline-none hover:underline focus-visible:underline"
                      >
                        {row.title}
                      </Link>
                      {row.version ? <span className="shrink-0 font-mono text-xs text-fg-subtle">{row.version}</span> : null}
                      {row.tags.length ? (
                        <span className="hidden shrink-0 items-center gap-1 text-xs text-fg-muted xl:flex">
                          {row.tags.slice(0, TAGS_SHOWN).map((tag) => (
                            <span key={tag} className="rounded-xs bg-muted px-1">
                              {tag}
                            </span>
                          ))}
                          {row.tags.length > TAGS_SHOWN ? (
                            <span title={row.tags.slice(TAGS_SHOWN).join(", ")}>
                              +{row.tags.length - TAGS_SHOWN}
                              <span className="sr-only"> more: {row.tags.slice(TAGS_SHOWN).join(", ")}</span>
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 whitespace-nowrap text-fg-muted">{row.productName}</td>
                  <td className="hidden px-3 whitespace-nowrap text-fg-muted xl:table-cell">{row.categoryName ?? "None"}</td>
                  <td className="px-3">
                    <StatusBadge status={row.status} hasUnpublishedChanges={row.hasUnpublishedChanges} trashed={row.trashed} />
                  </td>
                  <td className="px-3 whitespace-nowrap text-fg-muted">{row.authorName ?? "No author"}</td>
                  <td className="px-3 text-right whitespace-nowrap text-fg-muted tabular-nums">
                    {row.status === "scheduled" ? "For " : ""}
                    {formatDate(row.date)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="flex flex-col divide-y rounded-lg border bg-surface md:hidden">
          {rows.map((row, index) => (
            <li key={row.id} className={cn("flex gap-3 p-3", selected.has(row.id) && "bg-accent-subtle/50")}>
              {canEdit ? (
                <Checkbox className="mt-0.5" aria-label={`Select ${row.title}`} checked={selected.has(row.id)} onCheckedChange={(value) => toggle(row.id, value === true)} />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Link href={rowHref(row)} data-row-index={index} onFocus={() => setActive(index)} className="text-sm font-medium hover:underline">
                  {row.title}
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                  <StatusBadge status={row.status} hasUnpublishedChanges={row.hasUnpublishedChanges} trashed={row.trashed} />
                  <span>{row.productName}</span>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">{formatDate(row.date)}</span>
                  {meta(row)}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 text-sm text-fg-muted">
          <p className="hidden items-center gap-1.5 md:flex">
            <Kbd>j</Kbd>
            <Kbd>k</Kbd> move
            {canEdit ? (
              <>
                <Kbd className="ml-2">x</Kbd> select
              </>
            ) : null}
            <Kbd className="ml-2">Enter</Kbd> open
          </p>
          <div className="ml-auto flex items-center gap-2">
            {query.cursor ? (
              <Link href={hrefWith({ cursor: undefined })} className={buttonClasses({ size: "sm", variant: "ghost" })} scroll={false}>
                First page
              </Link>
            ) : null}
            {nextCursor ? (
              <Link href={hrefWith({ cursor: nextCursor })} className={buttonClasses({ size: "sm" })} scroll={false}>
                Next page <ChevronRight aria-hidden />
              </Link>
            ) : null}
          </div>
        </div>
      </>
    );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      {header}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        {statusNav}
        {controls}
      </div>
      {activeFilters}
      {bulkBar}
      <SuggestionDialog ai={ai} />
      <div className={cn("flex flex-col gap-4 transition-opacity", navigating && "opacity-60")} aria-busy={navigating}>
        {table}
      </div>
      <ConfirmDialog
        open={confirmTrash}
        onOpenChange={setConfirmTrash}
        title={`Move ${visibleSelected.length} ${visibleSelected.length === 1 ? "update" : "updates"} to trash?`}
        description={`Published updates leave the public changelog right away. You can restore them from the trash for 30 days, then they are deleted for good.`}
        confirmLabel="Move to trash"
        onConfirm={() => runBulk({ type: "trash" }, "Moved to trash")}
      />
      <Dialog open={report !== null} onOpenChange={(open) => !open && setReport(null)}>
        <DialogContent>
          <DialogHeader
            title={`${report?.failures.length ?? 0} ${report?.failures.length === 1 ? "update was" : "updates were"} not changed`}
            description={report?.done ? `${report.done} ${report.done === 1 ? "update was" : "updates were"} changed.` : "None of the selected updates were changed."}
          />
          <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-md border text-sm">
            {report?.failures.map((failure, index) => (
              <li key={index} className="flex flex-col gap-0.5 px-3 py-2">
                <span className="font-medium">{failure.title}</span>
                <span className="text-fg-muted">{failure.error}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
