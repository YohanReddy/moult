CREATE TYPE "public"."redirect_kind" AS ENUM('update', 'product');--> statement-breakpoint
CREATE TABLE "slug_redirects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "redirect_kind" NOT NULL,
	"from_slug" text NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "verification_token" text DEFAULT gen_random_uuid()::text NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ALTER COLUMN "verification_token" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "ownership_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "dns_records" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "check_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "last_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "activated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "misconfigured_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "accent_color" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "font" text DEFAULT 'editorial' NOT NULL;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "logo_light_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "logo_dark_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "favicon_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "og_image_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "headline" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "tagline" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "nav_links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "footer_text" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "footer_links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "social_links" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "seo_title_template" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "seo_description" text;--> statement-breakpoint
ALTER TABLE "themes" ADD COLUMN "custom_css" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "base_path" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "canonical_origin" text;--> statement-breakpoint
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slug_redirects_from_idx" ON "slug_redirects" USING btree ("workspace_id","kind","from_slug");--> statement-breakpoint
CREATE INDEX "slug_redirects_target_idx" ON "slug_redirects" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "domains_workspace_idx" ON "domains" USING btree ("workspace_id");--> statement-breakpoint

-- Old slugs are tenant data like any other.
ALTER TABLE slug_redirects ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE slug_redirects FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON slug_redirects USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE workspaces ADD CONSTRAINT workspaces_subdirectory_pair CHECK ((base_path IS NULL) = (canonical_origin IS NULL));
--> statement-breakpoint
ALTER TABLE workspaces ADD CONSTRAINT workspaces_base_path_shape CHECK (base_path IS NULL OR base_path ~ '^(/[a-z0-9][a-z0-9-]*)+$');
--> statement-breakpoint
ALTER TABLE themes ADD CONSTRAINT themes_accent_hex CHECK (accent_color IS NULL OR accent_color ~ '^#[0-9a-f]{6}$');
--> statement-breakpoint
ALTER TABLE themes ADD CONSTRAINT themes_custom_css_size CHECK (octet_length(custom_css) <= 20000);
--> statement-breakpoint
ALTER TABLE domains ADD CONSTRAINT domains_hostname_lowercase CHECK (hostname = lower(hostname));
