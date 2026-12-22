"use client";

import { ChevronRight, Download, Search, Trash2, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { removeSubscriberAction } from "../../email-actions";

type Status = "pending" | "active" | "unsubscribed" | "bounced" | "complained";
type Subscriber = { id: string; email: string; status: Status; products: string; confirmedAt: string | null; createdAt: string };
type Query = Partial<Record<"q" | "status" | "product" | "cursor", string>>;

const statuses: Record<Status, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  pending: { label: "Not confirmed", tone: "neutral" },
  unsubscribed: { label: "Unsubscribed", tone: "outline" },
  bounced: { label: "Bounced", tone: "warning" },
  complained: { label: "Marked as spam", tone: "danger" },
};
const ANY = "any";

export function SubscriberList({
  workspaceSlug,
  query,
  counts,
  products,
  subscribers,
  nextCursor,
}: {
  workspaceSlug: string;
  query: Query;
  counts: Record<Status, number>;
  products: { id: string; name: string }[];
  subscribers: Subscriber[];
  nextCursor: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState<Subscriber | null>(null);
  const base = `/app/${workspaceSlug}/subscribers`;
  const search = (patch: Query) => {
    const merged: Query = { ...query, cursor: undefined, ...patch };
    const text = new URLSearchParams(Object.entries(merged).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
    return text ? `?${text}` : "";
  };
  const navigate = (patch: Query) => start(() => router.replace(`${base}${search(patch)}`, { scroll: false }));
  const filtered = Boolean(query.q || query.status || query.product);
  const everyone = Object.values(counts).reduce((sum, count) => sum + count, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          role="search"
          className="relative"
          onSubmit={(event) => {
            event.preventDefault();
            navigate({ q: String(new FormData(event.currentTarget).get("q")).trim() || undefined });
          }}
        >
          <Search className="absolute top-2 left-2.5 size-4 text-fg-subtle" aria-hidden />
          <Input key={query.q ?? ""} type="search" name="q" defaultValue={query.q} maxLength={254} aria-label="Search by email" placeholder="Search by email" className="w-60 pl-8" />
        </form>
        <Select value={query.status ?? ANY} onValueChange={(value) => navigate({ status: value === ANY ? undefined : value })}>
          <SelectTrigger aria-label="Status" className="h-8 w-44 text-sm">
            <SelectValue>{query.status && query.status in statuses ? statuses[query.status as Status].label : "Any status"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any status ({everyone})</SelectItem>
            {(Object.keys(statuses) as Status[]).map((status) => (
              <SelectItem key={status} value={status}>
                {statuses[status].label} ({counts[status]})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {products.length > 1 ? (
          <Select value={query.product ?? ANY} onValueChange={(value) => navigate({ product: value === ANY ? undefined : value })}>
            <SelectTrigger aria-label="Product" className="h-8 w-44 text-sm">
              <SelectValue>{products.find((product) => product.id === query.product)?.name ?? "Any product"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any product</SelectItem>
              {products.map((product) => (
                <SelectItem key={product.id} value={product.id}>
                  {product.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => navigate({ q: undefined, status: undefined, product: undefined })}>
            <X aria-hidden /> Clear filters
          </Button>
        ) : null}
        {everyone ? (
          <a href={`${base}/export${search({})}`} download className={cn(buttonClasses({ size: "sm" }), "sm:ml-auto")}>
            <Download aria-hidden /> Export CSV
          </a>
        ) : null}
      </div>
      <div className={cn("flex flex-col gap-4 transition-opacity", pending && "opacity-60")} aria-busy={pending}>
        {subscribers.length === 0 ? (
          <div className="rounded-lg border bg-surface">
            <EmptyState icon={<Users aria-hidden />} title={filtered ? "No matches" : "No subscribers yet"} description={filtered ? "Nobody matches these filters." : "People show up here once they fill in the form on your changelog or in the widget."} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Products</TableHead>
                <TableHead>Since</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {subscribers.map((subscriber) => (
                <TableRow key={subscriber.id}>
                  <TableCell className="font-medium">{subscriber.email}</TableCell>
                  <TableCell>
                    <Badge tone={statuses[subscriber.status].tone} dot>
                      {statuses[subscriber.status].label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-fg-muted">{subscriber.products}</TableCell>
                  <TableCell className="whitespace-nowrap text-fg-muted tabular-nums">{formatDate(subscriber.confirmedAt ?? subscriber.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${subscriber.email}`} onClick={() => setRemoving(subscriber)}>
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {nextCursor || query.cursor ? (
          <div className="flex justify-end gap-2">
            {query.cursor ? (
              <Link href={`${base}${search({})}`} scroll={false} className={buttonClasses({ size: "sm", variant: "ghost" })}>
                Newest
              </Link>
            ) : null}
            {nextCursor ? (
              <Link href={`${base}${search({ cursor: nextCursor })}`} scroll={false} className={buttonClasses({ size: "sm" })}>
                Older <ChevronRight aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {removing ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setRemoving(null)}
          title="Remove this subscriber?"
          description={`${removing.email} is deleted for good, with their preferences and consent record. They can subscribe again later${removing.status === "bounced" || removing.status === "complained" ? ", and the address is no longer blocked" : ""}.`}
          confirmLabel="Remove"
          onConfirm={async () => {
            const result = await removeSubscriberAction(workspaceSlug, removing.id);
            if (result.ok) toast.success("Subscriber removed");
            else toast.error(result.error);
          }}
        />
      ) : null}
    </div>
  );
}
