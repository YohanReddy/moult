# Phase 2: Core publishing

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md`, `PROGRESS.md` first.

## Prerequisite
Phase 1 accepted. The vertical slice (signup to live page) works.

## Goal
Complete content management: products, categories, tags, collections, the full status workflow, scheduling, bulk work, and revision history. A team can run its real release process in Moult.

## Build

1. **Products**: create, edit, archive. Fields: name, slug (unique per workspace, reserved words blocked), description, logo, accent color override, visibility (public or hidden), default product flag. Every update belongs to exactly one product.
2. **Upload hardening** (bring Phase 1 uploads up to this standard): presigned uploads through the storage interface, size limits, MIME allowlist verified by magic bytes after upload, image dimension limits, immutable content-hashed object names. Raster images only (png, jpg, webp, gif). No SVG.
3. **Categories**: five defaults created with every workspace (Features, Improvements, Fixes, Security, Breaking changes). Defaults can be renamed and recolored, not deleted. Custom categories with a color from the token palette. Reorder.
4. **Tags**: created inline in the editor, workspace-scoped unique slug, rename, merge, delete.
5. **Collections**: name, slug, description, many-to-many with updates, drag-to-reorder, keyboard reorder. Dashboard only in this phase.
6. **Update fields**: product, one category, many tags, free-text version (max length, optional), release date, author. Keep the form simple.
7. **Status workflow**: draft, in review, scheduled, published, archived.
   - Allowed transitions live in one pure function with a table-driven test.
   - Workspace setting `requireReview` (default off). Off: Editors can publish. On: Editors submit for review, only Admin and Owner approve, publish, or request changes with a note.
   - Viewers are read-only everywhere.
8. **Scheduling**: schedule in the workspace timezone (add a timezone setting). Inngest delayed job. The job re-reads the update at run time and publishes only if it is still scheduled for that time, so reschedule and cancel are safe. Idempotent. Late runs still publish.
9. **List UX**: table with filters (status, product, category, tag, author, date range), full-text search over title, summary, and content using Postgres full-text search (GIN index, no new dependency), sort, cursor pagination, filter state in the URL, keyboard navigation (j/k move, x select, Enter open), bulk select.
10. **Bulk actions**: archive, restore, delete, change product, change category, add or remove tag. Optimistic updates, confirmation for destructive actions, per-item result report when some fail.
11. **Duplicate, restore, trash**: duplicate creates a draft copy with a fresh slug. Archived entries can be restored to draft. Delete is soft (trash) with a 30-day purge job.
12. **Revision history UI**: list, text diff of the MDX between two revisions, restore creates a new revision.
13. **Audit log**: record status changes, deletions, role changes, setting changes. Page for Owner and Admin with filters.

## Acceptance
- Role matrix test (table-driven): every action by every role, with `requireReview` on and off.
- Playwright: Editor submits for review, Admin requests changes, Editor revises, Admin approves and schedules, update goes live on schedule (drive the handler with a controlled clock).
- Bulk actions work on 100 items, partial failures are reported, nothing crosses workspaces.
- Unique constraints and cascade rules tested (deleting a product with updates is blocked with a clear message).
- Archived, trashed, and draft content never appears on public routes, RSS, sitemap, or search.
- Table and drag-reorder are fully keyboard operable. axe clean.
- All quality gates in `CLAUDE.md` pass.

## Out of scope
Public collection pages, theme customization, custom domains (Phase 3). API and webhooks (Phase 4).

Stop and wait for review.
