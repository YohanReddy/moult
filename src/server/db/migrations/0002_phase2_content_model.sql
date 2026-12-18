CREATE TYPE "public"."product_visibility" AS ENUM('public', 'hidden');--> statement-breakpoint
CREATE TABLE "collection_updates" (
	"workspace_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"update_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "collection_updates_collection_id_update_id_pk" PRIMARY KEY("collection_id","update_id")
);
--> statement-breakpoint
CREATE TABLE "collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "update_tags" (
	"workspace_id" uuid NOT NULL,
	"update_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "update_tags_update_id_tag_id_pk" PRIMARY KEY("update_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "sha256" text NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "width" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "height" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "color" text DEFAULT 'gray' NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "default_key" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "accent_color" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "visibility" "product_visibility" DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "version" text;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "release_date" date;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "scheduled_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') || setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') || setweight(to_tsvector('english'::regconfig, coalesce(content_mdx, '')), 'C')) STORED;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "timezone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "require_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_updates" ADD CONSTRAINT "collection_updates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_updates" ADD CONSTRAINT "collection_updates_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_updates" ADD CONSTRAINT "collection_updates_update_id_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "update_tags" ADD CONSTRAINT "update_tags_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "update_tags" ADD CONSTRAINT "update_tags_update_id_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "update_tags" ADD CONSTRAINT "update_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_updates_update_idx" ON "collection_updates" USING btree ("update_id");--> statement-breakpoint
CREATE UNIQUE INDEX "collections_workspace_slug_idx" ON "collections" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_workspace_slug_idx" ON "tags" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "update_tags_tag_idx" ON "update_tags" USING btree ("tag_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_logo_asset_id_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "updates" ADD CONSTRAINT "updates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_workspace_sha_idx" ON "assets" USING btree ("workspace_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_workspace_default_idx" ON "categories" USING btree ("workspace_id","default_key");--> statement-breakpoint
CREATE INDEX "updates_workspace_updated_idx" ON "updates" USING btree ("workspace_id","updated_at","id");--> statement-breakpoint
CREATE INDEX "updates_scheduled_idx" ON "updates" USING btree ("scheduled_for") WHERE "updates"."status" = 'scheduled';--> statement-breakpoint
CREATE INDEX "updates_deleted_idx" ON "updates" USING btree ("deleted_at") WHERE "updates"."deleted_at" is not null;--> statement-breakpoint
CREATE INDEX "updates_search_idx" ON "updates" USING gin ("search");