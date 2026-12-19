import { sql } from "drizzle-orm";
import {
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
    // Soft delete. Trashed updates are purged after 30 days by a job.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    search: tsvector("search").generatedAlwaysAs(
      sql`setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') || setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') || setweight(to_tsvector('english'::regconfig, coalesce(content_mdx, '')), 'C')`,
    ),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("updates_workspace_slug_idx").on(t.workspaceId, t.slug),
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
    // "autosave" snapshots, "publish" snapshots, or "restore" when an older revision was restored.
    reason: text("reason").notNull(),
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
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_workspace_idx").on(t.workspaceId, t.createdAt)],
);
