import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/* ---------------------------------------------------------------- Auth (Better Auth core schema) */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  ...timestamps,
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    uniqueIndex("accounts_provider_account_idx").on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/* ---------------------------------------------------------------- Workspaces and membership */

export const roleEnum = pgEnum("workspace_role", ["owner", "admin", "editor", "viewer"]);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // Also the public subdomain: <slug>.moult.site
  slug: text("slug").notNull().unique(),
  // IANA zone used to show and enter schedule times, e.g. "Europe/Berlin".
  timezone: text("timezone").notNull().default("UTC"),
  // When on, editors submit for review and only admins and owners publish or schedule.
  requireReview: boolean("require_review").notNull().default(false),
  // Subdirectory hosting (D35): the customer proxies <canonicalOrigin><basePath>/* to the subdomain.
  // Both set together, or neither.
  basePath: text("base_path"),
  canonicalOrigin: text("canonical_origin"),
  ...timestamps,
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("workspace_members_user_idx").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: roleEnum("role").notNull(),
    // SHA-256 of the token sent by email. The raw token is never stored.
    tokenHash: text("token_hash").notNull().unique(),
    invitedById: uuid("invited_by_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("invitations_workspace_idx").on(t.workspaceId),
    // One open invitation per email per workspace.
    uniqueIndex("invitations_open_email_idx")
      .on(t.workspaceId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
  ],
);

/* ---------------------------------------------------------------- Tenant content (RLS enforced) */

export const visibilityEnum = pgEnum("product_visibility", ["public", "hidden"]);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    logoAssetId: uuid("logo_asset_id").references(() => assets.id, { onDelete: "set null" }),
    // A palette token name (src/lib/palette.ts), never a raw color.
    accentColor: text("accent_color"),
    visibility: visibilityEnum("visibility").notNull().default("public"),
    isDefault: boolean("is_default").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("products_workspace_slug_idx").on(t.workspaceId, t.slug),
    uniqueIndex("products_one_default_idx").on(t.workspaceId).where(sql`${t.isDefault}`),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    // A palette token name (src/lib/palette.ts).
    color: text("color").notNull().default("gray"),
    position: integer("position").notNull().default(0),
    // Set on the five defaults (features, improvements, fixes, security, breaking). Defaults can be
    // renamed and recolored but not deleted.
    defaultKey: text("default_key"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("categories_workspace_slug_idx").on(t.workspaceId, t.slug),
    uniqueIndex("categories_workspace_default_idx").on(t.workspaceId, t.defaultKey),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("tags_workspace_slug_idx").on(t.workspaceId, t.slug)],
);

export const collections = pgTable(
  "collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    ...timestamps,
  },
  (t) => [uniqueIndex("collections_workspace_slug_idx").on(t.workspaceId, t.slug)],
);

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export type UpdateSource = {
  kind: "github_release" | "github_pull_request";
  repository: string;
  /** Release tag or pull request number, as shown to people: "v2.1.0" or "#214". */
  reference: string;
  url: string;
  commitSha: string | null;
};

export const updateStatusEnum = pgEnum("update_status", ["draft", "in_review", "scheduled", "published", "archived"]);

export const updates = pgTable(
  "updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    status: updateStatusEnum("status").notNull().default("draft"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    // Working copy edited in the dashboard. The public site reads publishedRevisionId instead.
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    summary: text("summary").notNull().default(""),
    contentMdx: text("content_mdx").notNull().default(""),
    version: text("version"),
    // The date readers see. Defaults to the publish date when unset.
    releaseDate: date("release_date", { mode: "string" }),
    publishedRevisionId: uuid("published_revision_id"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    // Latest "request changes" note from a reviewer, cleared when the update is resubmitted.
    reviewNote: text("review_note"),
    // Whether publishing emails subscribers. Null follows the workspace setting.
    emailSubscribers: boolean("email_subscribers"),
    // Where a drafted-for-you update came from (Phase 4: GitHub). Shown in the editor.
    source: jsonb("source").$type<UpdateSource>(),
    // Identifies the source event, so the same release or pull request never drafts twice.
    sourceKey: text("source_key"),
    // Soft delete. Trashed updates are purged after 30 days by a job.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    search: tsvector("search").generatedAlwaysAs(
      sql`setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') || setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') || setweight(to_tsvector('english'::regconfig, coalesce(content_mdx, '')), 'C')`,
    ),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("updates_workspace_slug_idx").on(t.workspaceId, t.slug),
    uniqueIndex("updates_source_key_idx").on(t.workspaceId, t.sourceKey),
    index("updates_workspace_status_idx").on(t.workspaceId, t.status, t.publishedAt),
    index("updates_workspace_updated_idx").on(t.workspaceId, t.updatedAt, t.id),
    index("updates_scheduled_idx").on(t.scheduledFor).where(sql`${t.status} = 'scheduled'`),
    index("updates_deleted_idx").on(t.deletedAt).where(sql`${t.deletedAt} is not null`),
    index("updates_search_idx").using("gin", t.search),
  ],
);

export const updateTags = pgTable(
  "update_tags",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    updateId: uuid("update_id")
      .notNull()
      .references(() => updates.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.updateId, t.tagId] }), index("update_tags_tag_idx").on(t.tagId)],
);

export const collectionUpdates = pgTable(
  "collection_updates",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    updateId: uuid("update_id")
      .notNull()
      .references(() => updates.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.updateId] }), index("collection_updates_update_idx").on(t.updateId)],
);

export const updateRevisions = pgTable(
  "update_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    updateId: uuid("update_id")
      .notNull()
      .references(() => updates.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    contentMdx: text("content_mdx").notNull(),
    // "autosave" snapshots, "publish" snapshots, "restore" when an older revision was restored, or
    // "suggestion" when someone applied what AI wrote.
    reason: text("reason").notNull(),
    // Who wrote the text of this snapshot.
    source: text("source").$type<"person" | "ai">().notNull().default("person"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Public search reads published revisions only, so unpublished edits can never match (D33).
    search: tsvector("search").generatedAlwaysAs(
      sql`setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') || setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') || setweight(to_tsvector('english'::regconfig, coalesce(content_mdx, '')), 'C')`,
    ),
  },
  (t) => [index("update_revisions_update_idx").on(t.updateId, t.createdAt), index("update_revisions_search_idx").using("gin", t.search)],
);

export const domainStatusEnum = pgEnum("domain_status", ["pending_ownership", "verifying", "active", "misconfigured", "failed"]);

// Custom domains (Phase 3). Hostnames are globally unique, so this table has no RLS: the
// proxy resolves a host before any workspace is known. Access goes through the domain service.
export const domains = pgTable(
  "domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull().unique(),
    status: domainStatusEnum("status").notNull().default("pending_ownership"),
    // Ownership proof: a TXT record at _moult-verify.<hostname> with this value.
    verificationToken: text("verification_token").notNull(),
    ownershipVerifiedAt: timestamp("ownership_verified_at", { withTimezone: true }),
    // DNS records the customer must create, as returned by the hosting provider.
    dnsRecords: jsonb("dns_records").$type<{ type: string; name: string; value: string }[]>().notNull().default([]),
    lastError: text("last_error"),
    checkAttempts: integer("check_attempts").notNull().default(0),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    // Unverified claims and setups that never complete are given up after seven days.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    misconfiguredNotifiedAt: timestamp("misconfigured_notified_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("domains_workspace_idx").on(t.workspaceId)],
);

export const colorModeEnum = pgEnum("color_mode", ["light", "dark", "system"]);

export type ThemeLink = { label: string; url: string };
export type ThemeSocial = Partial<Record<"x" | "github" | "linkedin" | "youtube" | "discord" | "mastodon" | "bluesky", string>>;

// One row per workspace. Every field is validated by the theme schema in src/lib/theme before it is
// written, and again when it is read for rendering.
export const themes = pgTable("themes", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  colorMode: colorModeEnum("color_mode").notNull().default("light"),
  // A hex color chosen by the customer, or null for the Moult default accent.
  accentColor: text("accent_color"),
  font: text("font").notNull().default("editorial"),
  logoLightAssetId: uuid("logo_light_asset_id"),
  logoDarkAssetId: uuid("logo_dark_asset_id"),
  faviconAssetId: uuid("favicon_asset_id"),
  ogImageAssetId: uuid("og_image_asset_id"),
  headline: text("headline"),
  tagline: text("tagline"),
  navLinks: jsonb("nav_links").$type<ThemeLink[]>().notNull().default([]),
  footerText: text("footer_text"),
  footerLinks: jsonb("footer_links").$type<ThemeLink[]>().notNull().default([]),
  socialLinks: jsonb("social_links").$type<ThemeSocial>().notNull().default({}),
  seoTitleTemplate: text("seo_title_template"),
  seoDescription: text("seo_description"),
  // Sanitized on save (src/lib/theme/css.ts) and scoped to the theme root.
  customCss: text("custom_css").notNull().default(""),
  // Only counts on plans that may hide it.
  showBadge: boolean("show_badge").notNull().default(true),
  ...timestamps,
});

export const redirectKindEnum = pgEnum("redirect_kind", ["update", "product"]);

// Old public slugs. When an update or product slug changes, the old slug is kept here and public
// requests for it are redirected (308) to the current slug of the target.
export const slugRedirects = pgTable(
  "slug_redirects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: redirectKindEnum("kind").notNull(),
    fromSlug: text("from_slug").notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("slug_redirects_from_idx").on(t.workspaceId, t.kind, t.fromSlug), index("slug_redirects_target_idx").on(t.targetId)],
);

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    // Immutable, content-hashed: <workspaceId>/<sha256>.<ext>
    storageKey: text("storage_key").notNull().unique(),
    sha256: text("sha256").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assets_workspace_idx").on(t.workspaceId), uniqueIndex("assets_workspace_sha_idx").on(t.workspaceId, t.sha256)],
);

// Append-only. The migration revokes UPDATE and DELETE from the application role.
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    // Set instead of actorId when an API key made the change.
    apiKeyId: uuid("api_key_id").references(() => apiKeys.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_workspace_idx").on(t.workspaceId, t.createdAt)],
);

/* ---------------------------------------------------------------- Developer platform (Phase 4) */

// No RLS, like domains: a request is matched to a key by hash before any workspace is known.
// Access goes through the API key service. Keys are revoked, never deleted, so the audit log keeps names.
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // The first characters of the key, to recognize it by. The key itself is never stored.
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().notNull(),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("api_keys_workspace_idx").on(t.workspaceId)],
);

// Responses remembered for Idempotency-Key, for 24 hours. A row without a status is in progress.
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    apiKeyId: uuid("api_key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    status: integer("status"),
    response: jsonb("response").$type<unknown>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.apiKeyId, t.key] }), index("idempotency_keys_created_idx").on(t.createdAt)],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    events: text("events").array().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    // Encrypted (src/server/secrets.ts): signing needs the secret itself, so a hash would not do.
    secret: text("secret").notNull(),
    // After a rotation the old secret keeps signing too until this time, so receivers can switch over.
    previousSecret: text("previous_secret"),
    previousSecretExpiresAt: timestamp("previous_secret_expires_at", { withTimezone: true }),
    // Start of the current run of failures. Cleared by any success.
    failingSince: timestamp("failing_since", { withTimezone: true }),
    // Set when Moult turned the endpoint off, with the reason. Cleared when someone turns it on again.
    disabledReason: text("disabled_reason"),
    ...timestamps,
  },
  (t) => [index("webhook_endpoints_workspace_idx").on(t.workspaceId)],
);

export const deliveryStatusEnum = pgEnum("webhook_delivery_status", ["pending", "delivered", "failed"]);

// Outbox and log in one: rows are written in the transaction that made the change, so an event is
// never lost, and updated after every attempt. The id is the webhook-id receivers deduplicate on.
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    payload: jsonb("payload").$type<unknown>().notNull(),
    // Rapid edits to one update share one waiting update.updated delivery, carrying the latest state.
    coalesceKey: text("coalesce_key"),
    status: deliveryStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    durationMs: integer("duration_ms"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("webhook_deliveries_endpoint_idx").on(t.workspaceId, t.endpointId, t.createdAt),
    index("webhook_deliveries_due_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
    uniqueIndex("webhook_deliveries_coalesce_idx")
      .on(t.endpointId, t.coalesceKey)
      .where(sql`${t.status} = 'pending' and ${t.attempts} = 0`),
  ],
);

export const subscriberStatusEnum = pgEnum("subscriber_status", ["pending", "active", "unsubscribed", "bounced", "complained"]);

export const subscribers = pgTable(
  "subscribers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: subscriberStatusEnum("status").notNull().default("pending"),
    // False: only the products in subscription_preferences. A flag rather than "no rows means all",
    // so deleting someone's only product never signs them up for everything.
    allProducts: boolean("all_products").notNull().default(true),
    // Whether the consent they gave covers open and click tracking (D51).
    trackingConsent: boolean("tracking_consent").notNull().default(false),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    // Confirmation links sent before this moment no longer work.
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("subscribers_workspace_email_idx").on(t.workspaceId, sql`lower(${t.email})`),
    index("subscribers_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
  ],
);

export const subscriptionPreferences = pgTable(
  "subscription_preferences",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    subscriberId: uuid("subscriber_id").notNull(),
    productId: uuid("product_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.subscriberId, t.productId] }), index("subscription_preferences_product_idx").on(t.productId)],
);

export const consentSourceEnum = pgEnum("consent_source", ["page", "widget"]);

// One row each time someone confirms. Deleted with the subscriber.
export const consentRecords = pgTable(
  "consent_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    subscriberId: uuid("subscriber_id").notNull(),
    // Keyed hash of the address that confirmed. The address itself is never stored.
    ipHash: text("ip_hash").notNull(),
    source: consentSourceEnum("source").notNull(),
    consentVersion: text("consent_version").notNull(),
    // The exact words shown, since they include the workspace's name.
    consentText: text("consent_text").notNull(),
    // The workspace's own privacy policy as linked at the time, if it had one.
    privacyPolicyUrl: text("privacy_policy_url"),
    privacyPolicyVersion: text("privacy_policy_version"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("consent_records_subscriber_idx").on(t.subscriberId)],
);

/* ---------------------------------------------------------------- Email publishing (Phase 5) */

export const emailSettings = pgTable("email_settings", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  senderName: text("sender_name").notNull(),
  replyTo: text("reply_to").notNull(),
  // Required by law in every marketing email, so nothing is sent without it.
  postalAddress: text("postal_address").notNull(),
  // The default for updates that do not say otherwise.
  emailOnPublish: boolean("email_on_publish").notNull().default(false),
  tracking: boolean("tracking").notNull().default(false),
  privacyPolicyUrl: text("privacy_policy_url"),
  // The date the link was last changed, recorded with each consent.
  privacyPolicyVersion: text("privacy_policy_version"),
  ...timestamps,
});

export const emailSendStatusEnum = pgEnum("email_send_status", ["pending", "sending", "sent", "cancelled"]);

// One per update, ever: publishing again after unpublishing never emails the same people twice.
export const emailSends = pgTable(
  "email_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    updateId: uuid("update_id").notNull(),
    // The product at publish time decides who gets it, even if the update moves later.
    productId: uuid("product_id").notNull(),
    revisionId: uuid("revision_id").notNull(),
    status: emailSendStatusEnum("status").notNull().default("pending"),
    tracking: boolean("tracking").notNull().default(false),
    // Rendered once, before the first batch, so a retried batch is byte for byte the same.
    subject: text("subject"),
    html: text("html"),
    text: text("text"),
    senderName: text("sender_name").notNull(),
    replyTo: text("reply_to").notNull(),
    postalAddress: text("postal_address").notNull(),
    // Site address the links use, fixed for the same reason.
    siteBase: text("site_base"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("email_sends_update_idx").on(t.updateId),
    index("email_sends_workspace_idx").on(t.workspaceId, t.createdAt),
    index("email_sends_open_idx").on(t.workspaceId).where(sql`${t.status} in ('pending', 'sending')`),
  ],
);

// pending: not tried. sending: in a batch whose outcome is not recorded yet. skipped: no longer
// subscribed when its turn came. Delivery, bounces and the rest arrive later as timestamps.
export const emailRecipientStatusEnum = pgEnum("email_recipient_status", ["pending", "sending", "sent", "failed", "skipped"]);

export const emailRecipients = pgTable(
  "email_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sendId: uuid("send_id").notNull(),
    // Null once the subscriber is erased. The row stays, without anything personal, for the totals.
    subscriberId: uuid("subscriber_id"),
    status: emailRecipientStatusEnum("status").notNull().default("pending"),
    tracked: boolean("tracked").notNull().default(false),
    // The batch it was sent in, also the provider's idempotency key.
    batchId: uuid("batch_id"),
    batchStartedAt: timestamp("batch_started_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    providerId: text("provider_id"),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("email_recipients_once_idx").on(t.sendId, t.subscriberId),
    index("email_recipients_open_idx").on(t.sendId, t.status).where(sql`${t.status} in ('pending', 'sending')`),
    index("email_recipients_batch_idx").on(t.batchId),
    index("email_recipients_subscriber_idx").on(t.subscriberId),
  ],
);

// No RLS: a GitHub webhook names an installation, and this table says which workspace it belongs to.
export const githubInstallations = pgTable(
  "github_installations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationId: bigint("installation_id", { mode: "number" }).notNull().unique(),
    accountLogin: text("account_login").notNull(),
    // What the person who connected it can read on GitHub, as of then. Only these can be followed,
    // so nobody can use an installation to see a repository GitHub would not show them.
    repositories: jsonb("repositories").$type<{ id: number; fullName: string }[]>().notNull().default([]),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("github_installations_workspace_idx").on(t.workspaceId)],
);

export const githubRepositories = pgTable(
  "github_repositories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationId: uuid("installation_id")
      .notNull()
      .references(() => githubInstallations.id, { onDelete: "cascade" }),
    // GitHub's numeric id survives renames; the name is for display.
    repositoryId: bigint("repository_id", { mode: "number" }).notNull(),
    fullName: text("full_name").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    onRelease: boolean("on_release").notNull().default(true),
    onPullRequest: boolean("on_pull_request").notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex("github_repositories_repo_idx").on(t.workspaceId, t.repositoryId)],
);

// GitHub delivery ids already handled. Holds no tenant data. Purged after 30 days.
export const githubEvents = pgTable("github_events", {
  deliveryId: text("delivery_id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------------------------------------------------------- Billing (Phase 6) */

/** Dodo's own names, stored as they come. What they mean for access is decided once, in accessUntil. */
export const subscriptionStatusEnum = pgEnum("subscription_status", ["pending", "active", "past_due", "on_hold", "paused", "cancelled", "failed", "expired"]);

// One row per Dodo subscription. Written only by the billing webhook. No RLS: the public site's
// host lookup needs the plan before any workspace is chosen. Every query names the workspace.
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    dodoSubscriptionId: text("dodo_subscription_id").notNull().unique(),
    dodoCustomerId: text("dodo_customer_id").notNull(),
    plan: text("plan").$type<"pro">().notNull(),
    status: subscriptionStatusEnum("status").notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    // The workspace has the plan until this moment. Null when the subscription gives no access.
    accessUntil: timestamp("access_until", { withTimezone: true }),
    // When the plan's end was dealt with: recorded, announced, public site refreshed.
    lapsedAt: timestamp("lapsed_at", { withTimezone: true }),
    // Dodo's time for the newest event applied. Older ones that arrive late are ignored.
    lastEventAt: timestamp("last_event_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [
    index("subscriptions_workspace_idx").on(t.workspaceId),
    index("subscriptions_to_lapse_idx").on(t.accessUntil).where(sql`${t.lapsedAt} is null and ${t.accessUntil} is not null`),
  ],
);

// Billing webhook ids already handled, and what came of them, for reconciling with Dodo.
export const billingEvents = pgTable("billing_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  dodoSubscriptionId: text("dodo_subscription_id"),
  outcome: text("outcome").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------------------------------------------------------- Analytics (Phase 6) */

export const analyticsEventEnum = pgEnum("analytics_event", [
  "page_view",
  "update_view",
  "search",
  "widget_open",
  "widget_click",
  "subscribe",
  "unsubscribe",
  "email_sent",
  "email_delivered",
  "email_bounced",
  "email_complained",
  "email_opened",
  "email_clicked",
]);

/** The few extra facts some events have. Never anything that says who. */
export type AnalyticsProps = { query?: string; results?: number; source?: "page" | "widget"; tracked?: boolean };

// One row per thing that happened, kept 13 months. Never holds an address, an email or a subscriber:
// `visitor` is a hash with a random salt that is deleted a day later (D57). The update and product
// are plain ids, so deleting either does not rewrite history.
export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: analyticsEventEnum("type").notNull(),
    updateId: uuid("update_id"),
    productId: uuid("product_id"),
    visitor: text("visitor"),
    referrerHost: text("referrer_host"),
    path: text("path"),
    country: text("country"),
    device: text("device").$type<"desktop" | "mobile" | "tablet">(),
    props: jsonb("props").$type<AnalyticsProps>().notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("analytics_events_workspace_time_idx").on(t.workspaceId, t.occurredAt)],
);

// Finished days (UTC), added up. `metric` is an event type, or "views" for both kinds of view;
// `dimension` says what `value` is: an update id, a referrer, a search query.
export const analyticsDaily = pgTable(
  "analytics_daily",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    metric: text("metric").notNull(),
    dimension: text("dimension").notNull(),
    value: text("value").notNull(),
    events: integer("events").notNull(),
    visitors: integer("visitors").notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.day, t.metric, t.dimension, t.value] })],
);

// The last day in analytics_daily. Later days are read from the events themselves.
export const analyticsProgress = pgTable("analytics_progress", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  rolledThrough: date("rolled_through").notNull(),
});

// One random salt per UTC day, deleted when the day is over. Holds no tenant data.
export const analyticsSalts = pgTable("analytics_salts", {
  day: date("day").primaryKey(),
  salt: text("salt").notNull(),
});

/* ------------------------------------------------------------------ AI (Phase 6) */

/** Per-workspace AI settings. No row means AI is off. */
export const aiSettings = pgTable("ai_settings", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  voiceGuide: text("voice_guide").notNull().default(""),
  ...timestamps,
});

/** Every call to a model. Holds what was used and by whom, never the text that went in or came out. */
export const aiGenerations = pgTable(
  "ai_generations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    updateId: uuid("update_id").references(() => updates.id, { onDelete: "set null" }),
    feature: text("feature").notNull(),
    model: text("model").notNull(),
    // "started" stays when the server stopped before the answer was complete.
    status: text("status").$type<"started" | "completed" | "failed" | "cancelled">().notNull().default("started"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    // What it worked from: a pull request address, or the ids of updates.
    sourceRef: text("source_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    // When a person first applied the suggestion.
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [index("ai_generations_workspace_time_idx").on(t.workspaceId, t.createdAt)],
);

/** Where an update's text sits in meaning, to find updates about the same thing. Rebuilt whenever the text or the model changes. */
export const updateEmbeddings = pgTable(
  "update_embeddings",
  {
    updateId: uuid("update_id")
      .primaryKey()
      .references(() => updates.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentHash: text("content_hash").notNull(),
    model: text("model").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    ...timestamps,
  },
  (t) => [index("update_embeddings_workspace_idx").on(t.workspaceId)],
);
