CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "update_embeddings" (
	"update_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"model" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "update_embeddings" ADD CONSTRAINT "update_embeddings_update_id_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "update_embeddings" ADD CONSTRAINT "update_embeddings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "update_embeddings_workspace_idx" ON "update_embeddings" USING btree ("workspace_id");
--> statement-breakpoint
ALTER TABLE update_embeddings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE update_embeddings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON update_embeddings USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
