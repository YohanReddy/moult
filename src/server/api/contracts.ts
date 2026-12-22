import { z } from "zod";
import { PALETTE } from "@/lib/palette";
import { WEBHOOK_EVENTS } from "@/lib/webhook-events";
import { UPDATE_STATUSES } from "@/lib/workflow";

/**
 * Request and response shapes of the REST API. These schemas validate every request and response at
 * runtime and are what the OpenAPI document is generated from, so the three cannot drift apart.
 */

const id = z.uuid().meta({ example: "0b5f6a52-6f0e-4d27-9a3b-0d8a4c1f7e10" });
const dateTime = z.iso.datetime().meta({ example: "2026-03-01T09:00:00.000Z" });
const slug = z.string().meta({ example: "dark-mode" });
const ref = z.strictObject({ id, name: z.string(), slug: z.string() });

export const errorCodes = ["bad_request", "unauthenticated", "forbidden", "not_found", "method_not_allowed", "conflict", "invalid", "too_large", "rate_limited", "internal"] as const;
export type ApiErrorCode = (typeof errorCodes)[number];

export const errorSchema = z
  .strictObject({
    error: z.strictObject({
      code: z.enum(errorCodes).describe("Stable, for programs."),
      message: z.string().describe("For people. The wording can change."),
      field: z.string().optional().describe("The request field at fault, when there is one."),
      issues: z
        .array(z.strictObject({ message: z.string(), line: z.number().int().optional() }))
        .optional()
        .describe("Every problem in rejected MDX content."),
      requestId: z.string().describe("Quote this when asking for help."),
    }),
  })
  .meta({ id: "Error" });

export const updateSchema = z
  .strictObject({
    id,
    title: z.string().meta({ example: "Dark mode" }),
    slug,
    summary: z.string(),
    content: z.string().describe("The body as MDX. For a published update this includes edits that are not live yet."),
    status: z.enum(UPDATE_STATUSES),
    hasUnpublishedChanges: z.boolean().describe("True when a published update has edits that are not live yet."),
    product: ref,
    category: ref.nullable(),
    tags: z.array(z.string()),
    version: z.string().nullable(),
    releaseDate: z.iso.date().nullable().describe("The date readers see, when it differs from the publishing date."),
    author: z.strictObject({ id, name: z.string() }).nullable(),
    url: z.url().nullable().describe("The public address. Null unless the update is published in a public product."),
    publishedAt: dateTime.nullable(),
    scheduledFor: dateTime.nullable(),
    createdAt: dateTime,
    updatedAt: dateTime,
  })
  .meta({ id: "Update" });

const updateFields = {
  title: z.string().min(1).max(160),
  slug: z.string().max(80).describe("The last part of the public address. Made from the title when left out."),
  summary: z.string().max(400),
  content: z.string().max(200_000).describe("MDX. Paragraphs, headings, lists, code, quotes, images and Callout are allowed. Expressions, imports and HTML are rejected."),
  product: z.string().min(1).max(80).describe("Product id or slug. The default product when left out."),
  category: z.string().min(1).max(80).nullable().describe("Category id or slug."),
  author: z.string().min(1).max(200).nullable().describe("A member's user id or email address."),
  tags: z.array(z.string().min(1).max(40)).max(20).describe("Tag names. Missing tags are created."),
  version: z.string().max(40).nullable(),
  releaseDate: z.iso.date().nullable(),
};

export const updateCreateSchema = z.strictObject(updateFields).partial().required({ title: true }).meta({ id: "UpdateCreate" });
export const updatePatchSchema = z.strictObject(updateFields).partial().meta({ id: "UpdatePatch" });
export const scheduleSchema = z.strictObject({ scheduledFor: z.iso.datetime({ offset: true }).describe("When to publish, at least a minute from now.") }).meta({ id: "UpdateSchedule" });

export const productSchema = z
  .strictObject({
    id,
    name: z.string(),
    slug: z.string(),
    description: z.string(),
    accentColor: z.enum(PALETTE).nullable(),
    visibility: z.enum(["public", "hidden"]),
    isDefault: z.boolean(),
    archived: z.boolean(),
    logoUrl: z.url().nullable(),
    updateCount: z.number().int(),
  })
  .meta({ id: "Product" });
const productFields = {
  name: z.string().min(1).max(60),
  slug: z.string().max(80).describe("Made from the name when left out."),
  description: z.string().max(280),
  accentColor: z.enum(PALETTE).nullable(),
  visibility: z.enum(["public", "hidden"]).describe("Updates in a hidden product stay off the site."),
};
export const productCreateSchema = z.strictObject(productFields).partial().required({ name: true }).meta({ id: "ProductCreate" });
export const productPatchSchema = z.strictObject(productFields).partial().meta({ id: "ProductPatch" });

export const categorySchema = z
  .strictObject({ id, name: z.string(), slug: z.string(), color: z.enum(PALETTE), position: z.number().int(), isDefault: z.boolean().describe("Default categories cannot be deleted."), updateCount: z.number().int() })
  .meta({ id: "Category" });
const categoryFields = { name: z.string().min(1).max(40), color: z.enum(PALETTE) };
export const categoryCreateSchema = z.strictObject(categoryFields).meta({ id: "CategoryCreate" });
export const categoryPatchSchema = z.strictObject(categoryFields).partial().meta({ id: "CategoryPatch" });

export const tagSchema = z.strictObject({ id, name: z.string(), slug: z.string(), updateCount: z.number().int() }).meta({ id: "Tag" });
export const tagInputSchema = z.strictObject({ name: z.string().min(1).max(40) }).meta({ id: "TagInput" });

export const collectionSchema = z.strictObject({ id, name: z.string(), slug: z.string(), description: z.string(), updateCount: z.number().int() }).meta({ id: "Collection" });
export const collectionDetailSchema = z
  .strictObject({
    id,
    name: z.string(),
    slug: z.string(),
    description: z.string(),
    updates: z.array(z.strictObject({ id, title: z.string(), status: z.enum(UPDATE_STATUSES) })).describe("In the order readers see them."),
  })
  .meta({ id: "CollectionDetail" });
const collectionFields = { name: z.string().min(1).max(80), slug: z.string().max(80).describe("Made from the name when left out."), description: z.string().max(400) };
export const collectionCreateSchema = z.strictObject(collectionFields).partial().required({ name: true }).meta({ id: "CollectionCreate" });
export const collectionPatchSchema = z.strictObject(collectionFields).partial().meta({ id: "CollectionPatch" });

export const subscriberStatuses = ["pending", "active", "unsubscribed", "bounced", "complained"] as const;
export const subscriberSchema = z
  .strictObject({ id, email: z.email(), status: z.enum(subscriberStatuses), confirmedAt: dateTime.nullable(), createdAt: dateTime })
  .meta({ id: "Subscriber" });
export const subscriberCountSchema = z
  .strictObject({ total: z.number().int(), byStatus: z.strictObject(Object.fromEntries(subscriberStatuses.map((status) => [status, z.number().int()])) as Record<(typeof subscriberStatuses)[number], z.ZodInt>) })
  .meta({ id: "SubscriberCount" });

export const webhookSchema = z
  .strictObject({
    id,
    url: z.url(),
    description: z.string(),
    events: z.array(z.enum(WEBHOOK_EVENTS)),
    enabled: z.boolean(),
    disabledReason: z.string().nullable().describe("Why Moult turned the endpoint off, when it did."),
    createdAt: dateTime,
    updatedAt: dateTime,
  })
  .meta({ id: "Webhook" });
export const webhookWithSecretSchema = webhookSchema.extend({ secret: z.string().describe("The signing secret. Shown only in this response.") }).meta({ id: "WebhookWithSecret" });
const webhookFields = { url: z.string().max(2000).describe("An https address reachable from the internet."), description: z.string().max(200), events: z.array(z.enum(WEBHOOK_EVENTS)).min(1), enabled: z.boolean() };
export const webhookCreateSchema = z.strictObject(webhookFields).partial().required({ url: true, events: true }).meta({ id: "WebhookCreate" });
export const webhookPatchSchema = z.strictObject(webhookFields).partial().meta({ id: "WebhookPatch" });

export const pageQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(400).optional().describe("The nextCursor of the previous page."),
};
export const pageOf = <T extends z.ZodType>(item: T) => z.strictObject({ data: z.array(item), nextCursor: z.string().nullable().describe("Pass as cursor to get the next page. Null on the last page.") });

/** The body of every webhook event (documented in /docs/webhooks). */
export const updateEventSchema = z.strictObject({
  type: z.enum(WEBHOOK_EVENTS).extract(["update.created", "update.updated", "update.published", "update.scheduled", "update.archived"]),
  timestamp: dateTime,
  data: z.strictObject({ update: updateSchema }),
});
export const subscriberEventSchema = z.strictObject({ type: z.literal("subscriber.created"), timestamp: dateTime, data: z.strictObject({ subscriber: subscriberSchema }) });
