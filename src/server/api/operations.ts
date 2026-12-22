import "server-only";
import { z } from "zod";
import type { Scope } from "@/lib/scopes";
import { slugify } from "@/lib/slug";
import { UPDATE_STATUSES } from "@/lib/workflow";
import type { ApiKeyActor } from "@/server/actor";
import { decodeCursor, encodeCursor, type Cursor } from "@/server/cursor";
import { AppError } from "@/server/errors";
import { createUpdateResource, getUpdateResource, listUpdateResources, patchUpdateResource, publishUpdateResource, transitionResource } from "@/server/services/content-api";
import { getSubscriberCounts, listSubscribers } from "@/server/services/subscribers";
import {
  addUpdatesToCollection,
  createCategory,
  createCollection,
  createProduct,
  createTag,
  deleteCategory,
  deleteCollection,
  deleteProduct,
  deleteTag,
  getCollection,
  listCategories,
  listCollections,
  listProducts,
  listTags,
  removeUpdateFromCollection,
  renameTag,
  updateCategory,
  updateCollection,
  updateProduct,
} from "@/server/services/taxonomy";
import { trashUpdate } from "@/server/services/updates";
import { createEndpoint, deleteEndpoint, getEndpoint, listEndpoints, rotateSecret, updateEndpoint } from "@/server/services/webhooks";
import * as c from "./contracts";

/** Every endpoint of the REST API: what it accepts, what it returns, the scope it needs, and the service it calls. */

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type Result<R> = { body: R; siteChanged?: boolean };

type Definition<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType> = {
  id: string;
  method: Method;
  /** Under /api/v1. `{name}` segments are UUIDs. */
  path: string;
  group: string;
  summary: string;
  description?: string;
  scope: Scope;
  query?: Q;
  body?: B;
  /** Left out for 204 No Content. */
  response?: R;
  status?: 200 | 201 | 204;
  /** Accepts an Idempotency-Key header. */
  idempotent?: boolean;
  handle: (request: { actor: ApiKeyActor; ws: string; params: Record<string, string>; query: z.output<Q>; body: z.output<B> }) => Promise<Result<z.input<R> | null>>;
};

export type Operation = Definition<z.ZodType, z.ZodType, z.ZodType>;

/** Keeps each definition's own types while checking it, then stores it in the common shape. */
function op<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(definition: Definition<Q, B, R>) {
  return definition as unknown as Operation;
}

function timeCursor(raw: string | undefined): Cursor | undefined {
  const cursor = decodeCursor(raw);
  if (raw && !cursor) throw new AppError("invalid", "This cursor is not valid. Use the nextCursor of the previous page.", "cursor");
  return cursor;
}

/** Pages a short list (at most a few thousand rows) by slug, which is unique in a workspace. */
function pageBySlug<T extends { slug: string }>(rows: T[], query: { limit: number; cursor?: string }) {
  const after = query.cursor ? Buffer.from(query.cursor, "base64url").toString("utf8") : null;
  const sorted = rows.toSorted((a, b) => (a.slug < b.slug ? -1 : 1)).filter((row) => after === null || row.slug > after);
  const items = sorted.slice(0, query.limit);
  return { items, nextCursor: sorted.length > query.limit ? Buffer.from(items[items.length - 1].slug).toString("base64url") : null };
}

function must<T>(row: T | null | undefined, name: string): T {
  if (!row) throw new AppError("not_found", `${name} not found.`);
  return row;
}

/* ------------------------------------------------------------------ Shapes */

type Rows<F extends (...args: never[]) => Promise<unknown[]>> = Awaited<ReturnType<F>>[number];

const asProduct = (row: Rows<typeof listProducts>) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description,
  accentColor: row.accentColor as z.input<typeof c.productSchema>["accentColor"],
  visibility: row.visibility,
  isDefault: row.isDefault,
  archived: row.archivedAt !== null,
  logoUrl: row.logoUrl,
  updateCount: row.updateCount,
});
const asCategory = (row: Rows<typeof listCategories>) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  color: row.color as z.input<typeof c.categorySchema>["color"],
  position: row.position,
  isDefault: row.defaultKey !== null,
  updateCount: row.updateCount,
});
const asWebhook = (row: Rows<typeof listEndpoints>) => ({
  id: row.id,
  url: row.url,
  description: row.description,
  events: row.events as z.input<typeof c.webhookSchema>["events"],
  enabled: row.enabled,
  disabledReason: row.disabledReason,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const product = async (actor: ApiKeyActor, ws: string, id: string) => must((await listProducts(actor, ws)).find((row) => row.id === id), "Product");
const category = async (actor: ApiKeyActor, ws: string, id: string) => must((await listCategories(actor, ws)).find((row) => row.id === id), "Category");
const tag = async (actor: ApiKeyActor, ws: string, id: string) => must((await listTags(actor, ws)).find((row) => row.id === id), "Tag");
const collection = async (actor: ApiKeyActor, ws: string, id: string) => {
  const { items, ...row } = must(await getCollection(actor, ws, id), "Collection");
  return { ...row, updates: items.filter((item) => !item.deletedAt).map(({ id: updateId, title, status }) => ({ id: updateId, title, status })) };
};
const webhook = async (actor: ApiKeyActor, ws: string, id: string) => asWebhook(must(await getEndpoint(actor, ws, id), "Webhook endpoint"));

/**
 * Write scopes do not include reading, but a write answers with the object it wrote. The lookup
 * behind that answer runs with read access to the same kind of object, and nothing else.
 */
const reading = (actor: ApiKeyActor, scope: Scope): ApiKeyActor => ({ ...actor, scopes: [scope] });

const page = z.strictObject(c.pageQuery);

const updateAction = (id: string, verb: string, summary: string, description: string, scope: Scope, transition: "unpublish" | "unschedule" | "archive" | "restore") =>
  op({
    id,
    method: "POST",
    path: `/updates/{id}/${verb}`,
    group: "Updates",
    summary,
    description,
    scope,
    response: c.updateSchema,
    idempotent: true,
    handle: async ({ actor, ws, params }) => {
      const { update, siteChanged } = await transitionResource(actor, ws, params.id, { transition });
      return { body: update, siteChanged };
    },
  });

export const operations: Operation[] = [
  /* ---------------------------------------------------------------- Updates */
  op({
    id: "listUpdates",
    method: "GET",
    path: "/updates",
    group: "Updates",
    summary: "List updates",
    description: "Newest first. Includes drafts; filter by status to leave them out. Updates in the trash are never returned.",
    scope: "updates:read",
    query: z.strictObject({
      ...c.pageQuery,
      status: z.enum(UPDATE_STATUSES).optional(),
      slug: z.string().max(80).optional().describe("Exactly this slug."),
      product: z.string().max(80).optional().describe("Product id or slug."),
      category: z.string().max(80).optional().describe("Category id or slug."),
      tag: z.string().max(80).optional().describe("Tag id or slug."),
      q: z.string().max(200).optional().describe("Full-text search."),
    }),
    response: c.pageOf(c.updateSchema),
    handle: async ({ actor, ws, query: { cursor, ...filters } }) => {
      const result = await listUpdateResources(actor, ws, { ...filters, cursor: timeCursor(cursor) });
      return { body: { data: result.items, nextCursor: encodeCursor(result.nextCursor) } };
    },
  }),
  op({
    id: "createUpdate",
    method: "POST",
    path: "/updates",
    group: "Updates",
    summary: "Create an update",
    description: "Creates a draft. Publish it with a second request.",
    scope: "updates:write",
    body: c.updateCreateSchema,
    response: c.updateSchema,
    status: 201,
    idempotent: true,
    handle: async ({ actor, ws, body }) => ({ body: await createUpdateResource(actor, ws, body) }),
  }),
  op({
    id: "getUpdate",
    method: "GET",
    path: "/updates/{id}",
    group: "Updates",
    summary: "Get an update",
    scope: "updates:read",
    response: c.updateSchema,
    handle: async ({ actor, ws, params }) => ({ body: await getUpdateResource(actor, ws, params.id) }),
  }),
  op({
    id: "editUpdate",
    method: "PATCH",
    path: "/updates/{id}",
    group: "Updates",
    summary: "Edit an update",
    description:
      "Changes only the fields you send. On a published update, new title, summary and content wait until you publish again; the other details change on the site at once and need the updates:publish scope.",
    scope: "updates:write",
    body: c.updatePatchSchema,
    response: c.updateSchema,
    handle: async ({ actor, ws, params, body }) => {
      const { update, siteChanged } = await patchUpdateResource(actor, ws, params.id, body);
      return { body: update, siteChanged };
    },
  }),
  op({
    id: "deleteUpdate",
    method: "DELETE",
    path: "/updates/{id}",
    group: "Updates",
    summary: "Move an update to trash",
    description: "Takes it off the site. It can be restored from the dashboard for 30 days. A published or scheduled update needs the updates:publish scope.",
    scope: "updates:write",
    status: 204,
    handle: async ({ actor, ws, params }) => ({ body: null, siteChanged: (await trashUpdate(actor, ws, params.id)).siteChanged }),
  }),
  op({
    id: "publishUpdate",
    method: "POST",
    path: "/updates/{id}/publish",
    group: "Updates",
    summary: "Publish an update",
    description: "Puts a draft on the site, or publishes the pending edits of a live update. Publishing something that is already live and unchanged does nothing.",
    scope: "updates:publish",
    response: c.updateSchema,
    idempotent: true,
    handle: async ({ actor, ws, params }) => {
      const { update, siteChanged } = await publishUpdateResource(actor, ws, params.id);
      return { body: update, siteChanged };
    },
  }),
  op({
    id: "scheduleUpdate",
    method: "POST",
    path: "/updates/{id}/schedule",
    group: "Updates",
    summary: "Schedule an update",
    scope: "updates:publish",
    body: c.scheduleSchema,
    response: c.updateSchema,
    idempotent: true,
    handle: async ({ actor, ws, params, body }) => {
      const { update, siteChanged } = await transitionResource(actor, ws, params.id, { transition: "schedule", scheduledFor: body.scheduledFor });
      return { body: update, siteChanged };
    },
  }),
  updateAction("unscheduleUpdate", "unschedule", "Cancel a scheduled update", "It becomes a draft again.", "updates:publish", "unschedule"),
  updateAction("unpublishUpdate", "unpublish", "Unpublish an update", "Takes it off the site and makes it a draft again.", "updates:publish", "unpublish"),
  updateAction("archiveUpdate", "archive", "Archive an update", "A published update also needs the updates:publish scope, because it leaves the site.", "updates:write", "archive"),
  updateAction("restoreUpdate", "restore", "Restore an archived update", "It becomes a draft.", "updates:write", "restore"),

  /* ---------------------------------------------------------------- Products */
  op({
    id: "listProducts",
    method: "GET",
    path: "/products",
    group: "Products",
    summary: "List products",
    scope: "products:read",
    query: page,
    response: c.pageOf(c.productSchema),
    handle: async ({ actor, ws, query }) => {
      const { items, nextCursor } = pageBySlug(await listProducts(actor, ws), query);
      return { body: { data: items.map(asProduct), nextCursor } };
    },
  }),
  op({
    id: "createProduct",
    method: "POST",
    path: "/products",
    group: "Products",
    summary: "Create a product",
    scope: "products:write",
    body: c.productCreateSchema,
    response: c.productSchema,
    status: 201,
    idempotent: true,
    handle: async ({ actor, ws, body }) => {
      const { id } = await createProduct(actor, ws, { slug: slugify(body.name), description: "", accentColor: null, visibility: "public", ...body, logoAssetId: null });
      return { body: asProduct(await product(reading(actor, "products:read"), ws, id)), siteChanged: true };
    },
  }),
  op({
    id: "getProduct",
    method: "GET",
    path: "/products/{id}",
    group: "Products",
    summary: "Get a product",
    scope: "products:read",
    response: c.productSchema,
    handle: async ({ actor, ws, params }) => ({ body: asProduct(await product(actor, ws, params.id)) }),
  }),
  op({
    id: "editProduct",
    method: "PATCH",
    path: "/products/{id}",
    group: "Products",
    summary: "Edit a product",
    scope: "products:write",
    body: c.productPatchSchema,
    response: c.productSchema,
    handle: async ({ actor, ws, params, body }) => {
      const reader = reading(actor, "products:read");
      const { name, slug, description, accentColor, visibility, logoAssetId } = await product(reader, ws, params.id);
      await updateProduct(actor, ws, params.id, { name, slug, description, accentColor: accentColor as z.input<typeof c.productSchema>["accentColor"], visibility, logoAssetId, ...body });
      return { body: asProduct(await product(reader, ws, params.id)), siteChanged: true };
    },
  }),
  op({
    id: "deleteProduct",
    method: "DELETE",
    path: "/products/{id}",
    group: "Products",
    summary: "Delete a product",
    description: "Only a product without updates can be deleted, and never the default one.",
    scope: "products:write",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await deleteProduct(actor, ws, params.id);
      return { body: null, siteChanged: true };
    },
  }),

  /* ---------------------------------------------------------------- Categories */
  op({
    id: "listCategories",
    method: "GET",
    path: "/categories",
    group: "Categories",
    summary: "List categories",
    scope: "categories:read",
    query: page,
    response: c.pageOf(c.categorySchema),
    handle: async ({ actor, ws, query }) => {
      const { items, nextCursor } = pageBySlug(await listCategories(actor, ws), query);
      return { body: { data: items.map(asCategory), nextCursor } };
    },
  }),
  op({
    id: "createCategory",
    method: "POST",
    path: "/categories",
    group: "Categories",
    summary: "Create a category",
    scope: "categories:write",
    body: c.categoryCreateSchema,
    response: c.categorySchema,
    status: 201,
    idempotent: true,
    handle: async ({ actor, ws, body }) => {
      const { id } = await createCategory(actor, ws, body);
      return { body: asCategory(await category(reading(actor, "categories:read"), ws, id)), siteChanged: true };
    },
  }),
  op({
    id: "getCategory",
    method: "GET",
    path: "/categories/{id}",
    group: "Categories",
    summary: "Get a category",
    scope: "categories:read",
    response: c.categorySchema,
    handle: async ({ actor, ws, params }) => ({ body: asCategory(await category(actor, ws, params.id)) }),
  }),
  op({
    id: "editCategory",
    method: "PATCH",
    path: "/categories/{id}",
    group: "Categories",
    summary: "Edit a category",
    description: "Renaming a category also changes its slug.",
    scope: "categories:write",
    body: c.categoryPatchSchema,
    response: c.categorySchema,
    handle: async ({ actor, ws, params, body }) => {
      const reader = reading(actor, "categories:read");
      const current = asCategory(await category(reader, ws, params.id));
      await updateCategory(actor, ws, params.id, { name: current.name, color: current.color, ...body });
      return { body: asCategory(await category(reader, ws, params.id)), siteChanged: true };
    },
  }),
  op({
    id: "deleteCategory",
    method: "DELETE",
    path: "/categories/{id}",
    group: "Categories",
    summary: "Delete a category",
    description: "Its updates stay and lose the category. Default categories cannot be deleted.",
    scope: "categories:write",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await category(reading(actor, "categories:read"), ws, params.id);
      await deleteCategory(actor, ws, params.id);
      return { body: null, siteChanged: true };
    },
  }),

  /* ---------------------------------------------------------------- Tags */
  op({
    id: "listTags",
    method: "GET",
    path: "/tags",
    group: "Tags",
    summary: "List tags",
    scope: "tags:read",
    query: page,
    response: c.pageOf(c.tagSchema),
    handle: async ({ actor, ws, query }) => {
      const { items, nextCursor } = pageBySlug(await listTags(actor, ws), query);
      return { body: { data: items, nextCursor } };
    },
  }),
  op({
    id: "createTag",
    method: "POST",
    path: "/tags",
    group: "Tags",
    summary: "Create a tag",
    description: "Not needed before using a tag: naming it on an update creates it.",
    scope: "tags:write",
    body: c.tagInputSchema,
    response: c.tagSchema,
    status: 201,
    idempotent: true,
    handle: async ({ actor, ws, body }) => {
      const { id } = await createTag(actor, ws, body.name);
      return { body: await tag(reading(actor, "tags:read"), ws, id) };
    },
  }),
  op({
    id: "getTag",
    method: "GET",
    path: "/tags/{id}",
    group: "Tags",
    summary: "Get a tag",
    scope: "tags:read",
    response: c.tagSchema,
    handle: async ({ actor, ws, params }) => ({ body: await tag(actor, ws, params.id) }),
  }),
  op({
    id: "renameTag",
    method: "PATCH",
    path: "/tags/{id}",
    group: "Tags",
    summary: "Rename a tag",
    scope: "tags:write",
    body: c.tagInputSchema,
    response: c.tagSchema,
    handle: async ({ actor, ws, params, body }) => {
      await renameTag(actor, ws, params.id, body.name);
      return { body: await tag(reading(actor, "tags:read"), ws, params.id), siteChanged: true };
    },
  }),
  op({
    id: "deleteTag",
    method: "DELETE",
    path: "/tags/{id}",
    group: "Tags",
    summary: "Delete a tag",
    description: "Removes it from every update.",
    scope: "tags:write",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await deleteTag(actor, ws, params.id);
      return { body: null, siteChanged: true };
    },
  }),

  /* ---------------------------------------------------------------- Collections */
  op({
    id: "listCollections",
    method: "GET",
    path: "/collections",
    group: "Collections",
    summary: "List collections",
    scope: "collections:read",
    query: page,
    response: c.pageOf(c.collectionSchema),
    handle: async ({ actor, ws, query }) => {
      const { items, nextCursor } = pageBySlug(await listCollections(actor, ws), query);
      return { body: { data: items, nextCursor } };
    },
  }),
  op({
    id: "createCollection",
    method: "POST",
    path: "/collections",
    group: "Collections",
    summary: "Create a collection",
    scope: "collections:write",
    body: c.collectionCreateSchema,
    response: c.collectionDetailSchema,
    status: 201,
    idempotent: true,
    handle: async ({ actor, ws, body }) => {
      const { id } = await createCollection(actor, ws, { slug: slugify(body.name), description: "", ...body });
      return { body: await collection(reading(actor, "collections:read"), ws, id), siteChanged: true };
    },
  }),
  op({
    id: "getCollection",
    method: "GET",
    path: "/collections/{id}",
    group: "Collections",
    summary: "Get a collection and its updates",
    scope: "collections:read",
    response: c.collectionDetailSchema,
    handle: async ({ actor, ws, params }) => ({ body: await collection(actor, ws, params.id) }),
  }),
  op({
    id: "editCollection",
    method: "PATCH",
    path: "/collections/{id}",
    group: "Collections",
    summary: "Edit a collection",
    scope: "collections:write",
    body: c.collectionPatchSchema,
    response: c.collectionDetailSchema,
    handle: async ({ actor, ws, params, body }) => {
      const reader = reading(actor, "collections:read");
      const { name, slug, description } = await collection(reader, ws, params.id);
      await updateCollection(actor, ws, params.id, { name, slug, description, ...body });
      return { body: await collection(reader, ws, params.id), siteChanged: true };
    },
  }),
  op({
    id: "deleteCollection",
    method: "DELETE",
    path: "/collections/{id}",
    group: "Collections",
    summary: "Delete a collection",
    description: "Its updates stay.",
    scope: "collections:write",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await deleteCollection(actor, ws, params.id);
      return { body: null, siteChanged: true };
    },
  }),
  op({
    id: "addToCollection",
    method: "PUT",
    path: "/collections/{id}/updates/{updateId}",
    group: "Collections",
    summary: "Add an update to a collection",
    description: "Adds it at the end. An update that is already there keeps its place.",
    scope: "collections:write",
    response: c.collectionDetailSchema,
    handle: async ({ actor, ws, params }) => {
      if (!(await addUpdatesToCollection(actor, ws, params.id, [params.updateId]))) throw new AppError("not_found", "Update not found.");
      return { body: await collection(reading(actor, "collections:read"), ws, params.id), siteChanged: true };
    },
  }),
  op({
    id: "removeFromCollection",
    method: "DELETE",
    path: "/collections/{id}/updates/{updateId}",
    group: "Collections",
    summary: "Remove an update from a collection",
    scope: "collections:write",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await removeUpdateFromCollection(actor, ws, params.id, params.updateId);
      return { body: null, siteChanged: true };
    },
  }),

  /* ---------------------------------------------------------------- Subscribers */
  op({
    id: "listSubscribers",
    method: "GET",
    path: "/subscribers",
    group: "Subscribers",
    summary: "List subscribers",
    description: "Newest first. Read-only: people subscribe and unsubscribe themselves.",
    scope: "subscribers:read",
    query: z.strictObject({ ...c.pageQuery, status: z.enum(c.subscriberStatuses).optional() }),
    response: c.pageOf(c.subscriberSchema),
    handle: async ({ actor, ws, query }) => {
      const result = await listSubscribers(actor, ws, { status: query.status, limit: query.limit, cursor: timeCursor(query.cursor) });
      return {
        body: {
          data: result.items.map((row) => ({ id: row.id, email: row.email, status: row.status, confirmedAt: row.confirmedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() })),
          nextCursor: encodeCursor(result.nextCursor),
        },
      };
    },
  }),
  op({
    id: "countSubscribers",
    method: "GET",
    path: "/subscribers/count",
    group: "Subscribers",
    summary: "Count subscribers",
    scope: "subscribers:read",
    response: c.subscriberCountSchema,
    handle: async ({ actor, ws }) => {
      const byStatus = await getSubscriberCounts(actor, ws);
      return { body: { total: Object.values(byStatus).reduce((sum, count) => sum + count, 0), byStatus } };
    },
  }),

  /* ---------------------------------------------------------------- Webhooks */
  op({
    id: "listWebhooks",
    method: "GET",
    path: "/webhooks",
    group: "Webhooks",
    summary: "List webhook endpoints",
    description: "All of them: a workspace has at most 10.",
    scope: "webhooks:manage",
    response: c.pageOf(c.webhookSchema),
    handle: async ({ actor, ws }) => ({ body: { data: (await listEndpoints(actor, ws)).map(asWebhook), nextCursor: null } }),
  }),
  op({
    id: "createWebhook",
    method: "POST",
    path: "/webhooks",
    group: "Webhooks",
    summary: "Create a webhook endpoint",
    description: "The response holds the signing secret. It is not shown again.",
    scope: "webhooks:manage",
    body: c.webhookCreateSchema,
    response: c.webhookWithSecretSchema,
    status: 201,
    handle: async ({ actor, ws, body }) => {
      const { id, secret } = await createEndpoint(actor, ws, body);
      return { body: { ...(await webhook(actor, ws, id)), secret } };
    },
  }),
  op({
    id: "getWebhook",
    method: "GET",
    path: "/webhooks/{id}",
    group: "Webhooks",
    summary: "Get a webhook endpoint",
    scope: "webhooks:manage",
    response: c.webhookSchema,
    handle: async ({ actor, ws, params }) => ({ body: await webhook(actor, ws, params.id) }),
  }),
  op({
    id: "editWebhook",
    method: "PATCH",
    path: "/webhooks/{id}",
    group: "Webhooks",
    summary: "Edit a webhook endpoint",
    scope: "webhooks:manage",
    body: c.webhookPatchSchema,
    response: c.webhookSchema,
    handle: async ({ actor, ws, params, body }) => {
      await updateEndpoint(actor, ws, params.id, body);
      return { body: await webhook(actor, ws, params.id) };
    },
  }),
  op({
    id: "deleteWebhook",
    method: "DELETE",
    path: "/webhooks/{id}",
    group: "Webhooks",
    summary: "Delete a webhook endpoint",
    description: "Its delivery log is deleted with it.",
    scope: "webhooks:manage",
    status: 204,
    handle: async ({ actor, ws, params }) => {
      await deleteEndpoint(actor, ws, params.id);
      return { body: null };
    },
  }),
  op({
    id: "rotateWebhookSecret",
    method: "POST",
    path: "/webhooks/{id}/rotate-secret",
    group: "Webhooks",
    summary: "Rotate the signing secret",
    description: "Returns a new secret. For 24 hours deliveries are signed with both, so you can switch without missing any.",
    scope: "webhooks:manage",
    response: c.webhookWithSecretSchema,
    handle: async ({ actor, ws, params }) => {
      const { secret } = await rotateSecret(actor, ws, params.id);
      return { body: { ...(await webhook(actor, ws, params.id)), secret } };
    },
  }),
];
