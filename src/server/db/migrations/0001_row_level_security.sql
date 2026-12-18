-- Row level security on tenant content tables (D5). Defense in depth: services already scope every
-- query by workspace through withWorkspace(), which sets app.workspace_id for the transaction.
-- FORCE applies the policies to the table owner too, so the application role cannot skip them.
-- When app.workspace_id is unset, nullif(...) yields NULL and no rows match: deny by default.

CREATE FUNCTION app_workspace_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.workspace_id', true), '')::uuid $$;
--> statement-breakpoint

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE products FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON products USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON categories USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE updates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE updates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON updates USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE update_revisions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE update_revisions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON update_revisions USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE themes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE themes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON themes USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE assets FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON assets USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

-- Audit log is append-only: read and insert policies only, so UPDATE and DELETE match no rows.
-- (Cascading deletes from workspaces run as referential actions, which bypass row security.)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_read ON audit_logs FOR SELECT USING (workspace_id = app_workspace_id());
--> statement-breakpoint
CREATE POLICY tenant_append ON audit_logs FOR INSERT WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

-- The published revision must belong to the same update. Declared here because the two tables
-- reference each other.
ALTER TABLE updates
  ADD CONSTRAINT updates_published_revision_fk
  FOREIGN KEY (published_revision_id) REFERENCES update_revisions (id) ON DELETE SET NULL;
