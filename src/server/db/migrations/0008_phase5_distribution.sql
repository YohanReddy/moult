CREATE TYPE "public"."consent_source" AS ENUM('page', 'widget');--> statement-breakpoint
CREATE TYPE "public"."email_recipient_status" AS ENUM('pending', 'sending', 'sent', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."email_send_status" AS ENUM('pending', 'sending', 'sent', 'cancelled');--> statement-breakpoint
CREATE TABLE "consent_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"subscriber_id" uuid NOT NULL,
	"ip_hash" text NOT NULL,
	"source" "consent_source" NOT NULL,
	"consent_version" text NOT NULL,
	"consent_text" text NOT NULL,
	"privacy_policy_url" text,
	"privacy_policy_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"send_id" uuid NOT NULL,
	"subscriber_id" uuid,
	"status" "email_recipient_status" DEFAULT 'pending' NOT NULL,
	"tracked" boolean DEFAULT false NOT NULL,
	"batch_id" uuid,
	"batch_started_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"provider_id" text,
	"error" text,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"bounced_at" timestamp with time zone,
	"complained_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"clicked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "email_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"update_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"status" "email_send_status" DEFAULT 'pending' NOT NULL,
	"tracking" boolean DEFAULT false NOT NULL,
	"subject" text,
	"html" text,
	"text" text,
	"sender_name" text NOT NULL,
	"reply_to" text NOT NULL,
	"postal_address" text NOT NULL,
	"site_base" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_settings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"sender_name" text NOT NULL,
	"reply_to" text NOT NULL,
	"postal_address" text NOT NULL,
	"email_on_publish" boolean DEFAULT false NOT NULL,
	"tracking" boolean DEFAULT false NOT NULL,
	"privacy_policy_url" text,
	"privacy_policy_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_preferences" (
	"workspace_id" uuid NOT NULL,
	"subscriber_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "subscription_preferences_subscriber_id_product_id_pk" PRIMARY KEY("subscriber_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "subscribers" ADD COLUMN "all_products" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscribers" ADD COLUMN "tracking_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscribers" ADD COLUMN "unsubscribed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "updates" ADD COLUMN "email_subscribers" boolean;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_recipients" ADD CONSTRAINT "email_recipients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_sends" ADD CONSTRAINT "email_sends_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_settings" ADD CONSTRAINT "email_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_preferences" ADD CONSTRAINT "subscription_preferences_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_records_subscriber_idx" ON "consent_records" USING btree ("subscriber_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_recipients_once_idx" ON "email_recipients" USING btree ("send_id","subscriber_id");--> statement-breakpoint
CREATE INDEX "email_recipients_open_idx" ON "email_recipients" USING btree ("send_id","status") WHERE "email_recipients"."status" in ('pending', 'sending');--> statement-breakpoint
CREATE INDEX "email_recipients_batch_idx" ON "email_recipients" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "email_recipients_subscriber_idx" ON "email_recipients" USING btree ("subscriber_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_sends_update_idx" ON "email_sends" USING btree ("update_id");--> statement-breakpoint
CREATE INDEX "email_sends_workspace_idx" ON "email_sends" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "email_sends_open_idx" ON "email_sends" USING btree ("workspace_id") WHERE "email_sends"."status" in ('pending', 'sending');--> statement-breakpoint
CREATE INDEX "subscription_preferences_product_idx" ON "subscription_preferences" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "subscribers_workspace_created_idx" ON "subscribers" USING btree ("workspace_id","created_at","id");
--> statement-breakpoint

-- Row level security on the new tenant tables (D5).
ALTER TABLE subscription_preferences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE subscription_preferences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON subscription_preferences USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE consent_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON consent_records USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE email_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE email_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON email_settings USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE email_sends ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE email_sends FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON email_sends USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE email_recipients ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE email_recipients FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON email_recipients USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

-- Links between tenant rows can never cross workspaces (D28).
CREATE UNIQUE INDEX subscribers_workspace_id_idx ON subscribers (workspace_id, id);
--> statement-breakpoint
CREATE UNIQUE INDEX email_sends_workspace_id_idx ON email_sends (workspace_id, id);
--> statement-breakpoint
ALTER TABLE subscription_preferences ADD CONSTRAINT subscription_preferences_same_workspace_subscribers_fk
  FOREIGN KEY (workspace_id, subscriber_id) REFERENCES subscribers (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE subscription_preferences ADD CONSTRAINT subscription_preferences_same_workspace_products_fk
  FOREIGN KEY (workspace_id, product_id) REFERENCES products (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE consent_records ADD CONSTRAINT consent_records_same_workspace_subscribers_fk
  FOREIGN KEY (workspace_id, subscriber_id) REFERENCES subscribers (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE email_sends ADD CONSTRAINT email_sends_same_workspace_updates_fk
  FOREIGN KEY (workspace_id, update_id) REFERENCES updates (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE email_recipients ADD CONSTRAINT email_recipients_same_workspace_email_sends_fk
  FOREIGN KEY (workspace_id, send_id) REFERENCES email_sends (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE email_recipients ADD CONSTRAINT email_recipients_same_workspace_subscribers_fk
  FOREIGN KEY (workspace_id, subscriber_id) REFERENCES subscribers (workspace_id, id) ON DELETE SET NULL (subscriber_id);
