import "server-only";
import { z } from "zod";
import { toCsv } from "@/lib/csv";
import type { Actor } from "@/server/actor";
import { decodeCursor, encodeCursor, type Cursor } from "@/server/cursor";
import {
  countSubscribers,
  deleteSubscriber,
  selectSubscriberPage,
  selectSubscribersForExport,
  type SubscriberFilters,
  type SubscriberStatus,
} from "@/server/db/queries/subscribers";
import { AppError } from "@/server/errors";
import { authorizeAction } from "./workspaces";

/** Reading and removing subscribers from the dashboard and the API. Joining and leaving is up to them (subscriptions.ts). */
export async function listSubscribers(actor: Actor, workspaceId: string, filters: SubscriberFilters & { cursor?: Cursor; limit: number }) {
  await authorizeAction(actor, workspaceId, "subscribers.read");
  return selectSubscriberPage({ workspaceId }, filters);
}

export async function getSubscriberCounts(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "subscribers.read");
  return countSubscribers({ workspaceId });
}

const uuid = z.uuid();
const STATUSES = ["pending", "active", "unsubscribed", "bounced", "complained"] as const satisfies SubscriberStatus[];

const filterSchema = z.object({
  q: z
    .string()
    .trim()
    .max(254)
    .transform((value) => value || undefined)
    .optional()
    .catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
  product: uuid.optional().catch(undefined),
});

/** Raw values as they arrive from the address bar. Anything malformed is ignored. */
export type SubscriberQuery = Partial<Record<"q" | "status" | "product" | "cursor", string>>;

const readFilters = (query: SubscriberQuery): SubscriberFilters => {
  const { q, status, product } = filterSchema.parse(query);
  return { q, status, productId: product };
};

export async function browseSubscribers(userId: string, workspaceId: string, query: SubscriberQuery) {
  const page = await listSubscribers(userId, workspaceId, { ...readFilters(query), cursor: decodeCursor(query.cursor), limit: 50 });
  return { items: page.items, nextCursor: encodeCursor(page.nextCursor) };
}

/** Everyone matching the filters, as CSV. The export is written to the audit log. */
export async function exportSubscribers(userId: string, workspaceId: string, query: SubscriberQuery) {
  await authorizeAction(userId, workspaceId, "subscribers.manage");
  const rows = await selectSubscribersForExport({ workspaceId }, userId, readFilters(query));
  return toCsv([
    ["email", "status", "products", "requested_at", "confirmed_at", "unsubscribed_at", "consent_at", "consent_source", "consent_version"],
    ...rows.map((row) => [
      row.email,
      row.status,
      row.allProducts ? "All" : row.products.join("; "),
      row.createdAt.toISOString(),
      row.confirmedAt?.toISOString() ?? "",
      row.unsubscribedAt?.toISOString() ?? "",
      row.consentedAt?.toISOString() ?? "",
      row.source ?? "",
      row.consentVersion ?? "",
    ]),
  ]);
}

/** Deletes a subscriber and everything held about them, for erasure requests. */
export async function removeSubscriber(userId: string, workspaceId: string, id: string) {
  await authorizeAction(userId, workspaceId, "subscribers.manage");
  if (!uuid.safeParse(id).success || !(await deleteSubscriber({ workspaceId }, userId, id))) throw new AppError("not_found", "Subscriber not found.");
}
