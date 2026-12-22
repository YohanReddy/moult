import { ChevronRight, Mail } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatInZone } from "@/lib/timezone";
import { decodeCursor, encodeCursor } from "@/server/cursor";
import { listSends } from "@/server/services/email-publishing";
import { readQuery, requireSubscriberAccess } from "../access";

export const metadata: Metadata = { title: "Sent emails" };

const statuses: Record<"pending" | "sending" | "sent" | "cancelled", { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "neutral" },
  sending: { label: "Sending", tone: "accent" },
  sent: { label: "Sent", tone: "success" },
  cancelled: { label: "Stopped", tone: "warning" },
};

/** "12 (48%)" of those the number is about. */
const share = (value: number, of: number) => (of ? `${value} (${Math.round((value / of) * 100)}%)` : String(value));

export default async function SentEmailsPage({ params, searchParams }: PageProps<"/app/[workspace]/subscribers/emails">) {
  const { user, access } = await requireSubscriberAccess((await params).workspace, "/emails");
  const { cursor } = readQuery(await searchParams);
  const page = await listSends(user.id, access.id, { cursor: decodeCursor(cursor), limit: 25 });
  const next = encodeCursor(page.nextCursor);
  const base = `/app/${access.slug}/subscribers/emails`;
  const tracked = page.items.some((send) => send.tracking);
  return (
    <>
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Sent emails</h1>
        <p className="text-sm text-fg-muted">Updates that went out by email, newest first.{tracked ? " Opens and clicks count only people who agreed to tracking." : ""}</p>
      </div>
      {page.items.length === 0 ? (
        <div className="rounded-lg border bg-surface">
          <EmptyState icon={<Mail aria-hidden />} title="No emails yet" description="When you publish an update with email turned on, its delivery shows up here." />
        </div>
      ) : (
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Update</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">Delivered</TableHead>
              <TableHead className="text-right">Bounced</TableHead>
              <TableHead className="text-right">Spam reports</TableHead>
              {tracked ? (
                <>
                  <TableHead className="text-right">Opened</TableHead>
                  <TableHead className="text-right">Clicked</TableHead>
                </>
              ) : null}
            </tr>
          </TableHeader>
          <TableBody>
            {page.items.map((send) => (
              <TableRow key={send.id}>
                <TableCell className="py-2">
                  <Link href={`/app/${access.slug}/updates/${send.updateId}`} className="font-medium hover:underline">
                    {send.title}
                  </Link>
                  <span className="block text-xs whitespace-nowrap text-fg-subtle">{formatInZone(send.createdAt, access.timezone)}</span>
                </TableCell>
                <TableCell>
                  <Badge tone={statuses[send.status].tone}>{statuses[send.status].label}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {send.sent}
                  {send.waiting ? <span className="block text-xs whitespace-nowrap text-fg-subtle">{send.waiting} {send.status === "cancelled" ? "not sent" : "to go"}</span> : null}
                  {send.failed ? <span className="block text-xs whitespace-nowrap text-danger-text">{send.failed} failed</span> : null}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap tabular-nums">{share(send.delivered, send.sent)}</TableCell>
                <TableCell className="text-right whitespace-nowrap tabular-nums">{share(send.bounced, send.sent)}</TableCell>
                <TableCell className="text-right whitespace-nowrap tabular-nums">{share(send.complained, send.sent)}</TableCell>
                {tracked ? (
                  <>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">{send.tracking ? share(send.opened, send.tracked) : "–"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">{send.tracking ? share(send.clicked, send.tracked) : "–"}</TableCell>
                  </>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {next || cursor ? (
        <div className="flex justify-end gap-2">
          {cursor ? (
            <Link href={base} className={buttonClasses({ size: "sm", variant: "ghost" })}>
              Newest
            </Link>
          ) : null}
          {next ? (
            <Link href={`${base}?cursor=${next}`} className={buttonClasses({ size: "sm" })}>
              Older <ChevronRight aria-hidden />
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
