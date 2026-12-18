-- Phase 2: row level security on the new tenant tables, composite foreign keys so that links
-- between tenant rows can never cross workspaces, and default categories for existing workspaces.

ALTER TABLE tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tags FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON tags USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE update_tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE update_tags FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON update_tags USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE collections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE collections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON collections USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint
ALTER TABLE collection_updates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE collection_updates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON collection_updates USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
--> statement-breakpoint

-- (workspace_id, id) keys that the composite foreign keys below point at.
CREATE UNIQUE INDEX updates_workspace_id_idx ON updates (workspace_id, id);
--> statement-breakpoint
CREATE UNIQUE INDEX tags_workspace_id_idx ON tags (workspace_id, id);
--> statement-breakpoint
CREATE UNIQUE INDEX collections_workspace_id_idx ON collections (workspace_id, id);
--> statement-breakpoint
CREATE UNIQUE INDEX categories_workspace_id_idx ON categories (workspace_id, id);
--> statement-breakpoint
CREATE UNIQUE INDEX products_workspace_id_idx ON products (workspace_id, id);
--> statement-breakpoint

ALTER TABLE update_tags ADD CONSTRAINT update_tags_same_workspace_update_fk
  FOREIGN KEY (workspace_id, update_id) REFERENCES updates (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE update_tags ADD CONSTRAINT update_tags_same_workspace_tag_fk
  FOREIGN KEY (workspace_id, tag_id) REFERENCES tags (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE collection_updates ADD CONSTRAINT collection_updates_same_workspace_collection_fk
  FOREIGN KEY (workspace_id, collection_id) REFERENCES collections (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE collection_updates ADD CONSTRAINT collection_updates_same_workspace_update_fk
  FOREIGN KEY (workspace_id, update_id) REFERENCES updates (workspace_id, id) ON DELETE CASCADE;
--> statement-breakpoint
-- Deleting a custom category clears it on its updates; only category_id is nulled.
ALTER TABLE updates ADD CONSTRAINT updates_same_workspace_category_fk
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id) ON DELETE SET NULL (category_id);
--> statement-breakpoint
-- A product with updates cannot be deleted (the service explains why before this fires).
ALTER TABLE updates ADD CONSTRAINT updates_same_workspace_product_fk
  FOREIGN KEY (workspace_id, product_id) REFERENCES products (workspace_id, id) ON DELETE RESTRICT;
--> statement-breakpoint

ALTER TABLE updates ADD CONSTRAINT updates_version_length CHECK (version IS NULL OR char_length(version) <= 40);
--> statement-breakpoint
ALTER TABLE updates ADD CONSTRAINT updates_scheduled_has_time CHECK (status <> 'scheduled' OR scheduled_for IS NOT NULL);
--> statement-breakpoint

-- Default categories for workspaces created before Phase 2. Migrations run as the database owner;
-- FORCE row level security applies to it too, so each insert sets the workspace context.
DO $$
DECLARE ws record;
BEGIN
  FOR ws IN SELECT id FROM workspaces LOOP
    PERFORM set_config('app.workspace_id', ws.id::text, true);
    INSERT INTO categories (workspace_id, name, slug, color, position, default_key) VALUES
      (ws.id, 'Features', 'features', 'blue', 0, 'features'),
      (ws.id, 'Improvements', 'improvements', 'green', 1, 'improvements'),
      (ws.id, 'Fixes', 'fixes', 'amber', 2, 'fixes'),
      (ws.id, 'Security', 'security', 'violet', 3, 'security'),
      (ws.id, 'Breaking changes', 'breaking-changes', 'red', 4, 'breaking')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END $$;
