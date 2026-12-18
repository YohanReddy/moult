# Progress

Update at every milestone. Be accurate, not optimistic.

## Status
- Current phase: Phase 2 (core publishing) complete, **awaiting review**. Phase 3 not started.
- Phase 0 accepted 2026-12-18. Phase 1 accepted 2026-12-18.
- Last quality gate run: 2026-12-18 (Phase 2, all gates, see gate log).

## Completed functionality
### Phase 0
- Design tokens, design system primitives, `/dev/design` kitchen sink, reference screens under `/dev/reference`, token lint rules. Spec in `DESIGN.md`.

### Phase 1
- **Setup:** Zod-validated env (`src/lib/env.ts`, fails fast with a list of bad variables), Drizzle schema and migrations for every Phase 1 table, `pnpm dev:up` (docker compose Postgres + migrations), Vitest with a separate `moult_test` database, `pnpm db:seed` (development only, local database only).
- **Tenancy:** `withWorkspace()` sets a transaction-local `app.workspace_id`; RLS with FORCE on tenant tables; role checks in services; lint rule forbidding schema or client imports outside `src/server/db`. The cross-tenant suite in `src/server/tenancy.test.ts` covers service refusals, the RLS backstop (no bypass role, filterless queries stay isolated, cross-tenant inserts rejected, audit log append-only), draft leaks, role enforcement and invitations.
- **Auth:** sign up, email verification (required), sign in, forgot and reset password, sign out. GitHub and Google sign-in when their env values are set.
- **Workspaces:** onboarding (workspace name, product name, changelog address with live availability check, light/dark/system theme), workspace switcher, settings (name, address), members (invite by email, role change, ownership transfer, remove, leave), invitation acceptance by the invited and verified address only.
- **App shell:** sidebar, workspace switcher, command menu (Cmd/Ctrl+K: new update, go to, view public changelog, switch workspace), user menu, mobile nav, skeletons via `loading.tsx`, toasts, confirmations for destructive actions.
- **Updates:** list with All/Drafts/Published tabs and search, desktop table and mobile list, row menus. The editor has a visual mode (Tiptap) and an MDX source mode (Monaco, self-hosted) over one MDX string, with inline issues that block switching to visual until fixed. Also: autosave (debounced, serialized, retried), Cmd/Ctrl+S, unsaved-changes guard, revision history with restore, preview in a new tab, publish, publish changes, unpublish, delete.
- **MDX:** parse, validate (no ESM, expressions, raw HTML, unknown components or unsafe URLs), canonical stringify, MDX ↔ Tiptap conversion. 12-fixture round-trip corpus plus 17 rejection cases.
- **Public site:** `*.localhost:3000` locally (`*.moult.site` in production) through `src/proxy.ts`. Feed, update page with older/newer links, RSS, sitemap, robots, canonical and Open Graph text metadata, light/dark/system per workspace. Content is cached with `use cache`, tagged per workspace, and invalidated on publish, unpublish and settings changes. Real 404s for unknown sites, drafts and unknown slugs come from Proxy (D19).
### Phase 2
- **Products:** create, edit, archive and restore, make default, delete (blocked with a clear message while the product has updates, including trashed ones). Fields: name, slug (unique per workspace, reserved words blocked), description, logo upload, accent color from the palette, visibility. Hidden products never reach the public site.
- **Uploads:** presigned, single-use upload URLs through the storage interface, magic-byte type check (png, jpeg, gif, webp), size and dimension limits, content-hashed immutable keys (D26). Used for product logos and editor images.
- **Categories:** the five defaults on every workspace (rename and recolor, not delete), custom categories with palette colors, reorder by drag or keyboard. **Tags:** created inline in the editor, rename, merge, delete, counts linking to the filtered list. **Collections:** name, slug, description, add updates by search, reorder by drag or keyboard, dashboard only (D31).
- **Update fields:** product, category, tags (up to 20), version, release date, author.
- **Workflow:** draft, in review, scheduled, published, archived, with the transition table and role matrix in `src/lib` (D24). Workspace settings gain "Require review before publishing" and a time zone. Request changes carries a note shown to the author. Duplicate, archive and restore, trash with a 30-day purge.
- **Scheduling:** in the workspace time zone, through Inngest with a re-read at run time and a catch-up sweep (D25, D30).
- **Updates list:** status tabs with counts, full-text search (D27), filters for product, category, tag, author and date range, sort, cursor pagination, all state in the URL. Keyboard: `/` search, `j`/`k` move, `x` select, `Enter` open, `Esc` clear. Bulk archive, restore, trash, restore from trash, change product, change category, add or remove tag, with optimistic updates, confirmation for trash, and a per-item report when some fail.
- **Revision history:** snapshot list, line diff of the MDX between any snapshot and another or the current draft, restore (which adds a snapshot).
- **Audit log:** status changes, deletions, role changes, settings and taxonomy changes, for owners and admins, filtered by area, person and date, in the workspace time zone.
- **Shell:** a designed not-found screen for workspace pages, and per-route loading skeletons so navigation shows a fallback at once.

## Current implementation
- Updates have a working copy and a published revision. Public routes read only the published revision. Edits to a live update stay private until "Publish changes" (checked by hand and in `tenancy.test.ts`).
- Development email goes to `.data/outbox/` as JSON (D21). Verification and invitation links are read from there.
- Seeded demo: workspace "Halyard" with two products (Halyard Platform, Halyard CLI), categories, tags and versions; five published updates, one in review and one scheduled, at `http://halyard.localhost:3000`. The demo sign-in email and local password are at the top of `src/server/db/seed.ts`.
- Scheduled updates publish when an Inngest job runs (`pnpm jobs:dev` locally, not started by default) or when the dev sweep is called (`POST /api/dev/scheduler`, see README).
- Uploaded files live under `.data/storage/` (local driver).

## Outstanding work
1. Review of Phase 2.
2. Phase 3 per `prompts/phase-3.md` after acceptance.

## Architectural decisions
- D17 host routing and the `/sites` folder, D18 auth configuration, D19 request-time 404s in Proxy, D20 local Postgres, D21 dev email outbox, D22 content model and MDX module, D23 Phase 1 dependencies (`docs/decisions.md`).
- D24 workflow and permissions, D25 scheduling with Inngest, D26 uploads, D27 search, D28 cross-workspace integrity, D29 palette, D30 time zones, D31 collections scope (`docs/decisions.md`).

## Known limitations
- OAuth (GitHub, Google) is wired but untested against the real providers: no client ids exist yet.
- Product, category, tags, version and release date are not versioned: changing them on a published update applies to the live page at once, and with review on an editor can change them without approval (D24, DEFERRED.md).
- The Inngest functions are covered through the services they call (`publishing.test.ts`) and the dev sweep; they have not been run against the Inngest dev server or Inngest Cloud on this machine.
- Uploads use the local storage driver only. The R2 driver is deferred (D26).
- Status tab counts on the updates list count the whole workspace, not the current filters.
- In the app, `notFound()` renders the designed not-found screen but the response status is 200, because the streamed shell has already been sent (the same cause as D19). Public site 404s are real (Proxy).
- Neither the app nor public sites have a favicon yet, so browsers log a 404 for `/favicon.ico`. That is the only failed Lighthouse Best Practices audit (96).
- Proxy runs one or two indexed reads per public page view to decide 404s (D19). Fine for launch; revisit at scale.
- Better Auth's rate limiter is per instance (in memory) until the shared limiter lands (D18).
- The dev server keeps its own in-memory cache. After `pnpm db:seed` against a running dev server, hard-refresh a public page once. Publishing from the dashboard invalidates normally.
- Grep gate exceptions are per line: a line that contains an allowed `placeholder=` attribute is skipped whole.
- Playwright uses a cached older Chromium headless shell via `PW_CHROMIUM_PATH` on this machine; `pnpm exec playwright install chromium` gives the bundled one. Lighthouse used Chrome for Testing via `CHROME_PATH`.
- Lighthouse figures come from a local production build on a laptop against a local database. Production numbers depend on database latency (see D19).

## Gate log
| Date | Milestone | typecheck | lint | unit | e2e | a11y | Lighthouse | Notes |
|---|---|---|---|---|---|---|---|---|
| 2026-12-18 | Phase 0 | pass | pass | n/a | 19/19 pass | 0 serious/critical, all pages, light and dark | not run | Screenshots reviewed at 1440 and 390 |
| 2026-12-18 | Phase 1 | pass | pass | 79/79 pass (MDX corpus, tokens, cross-tenant) | 25/25 pass (Phase 0 + Phase 1 signup-to-live flow) | 0 serious/critical on sign-up, onboarding, updates, editor, settings, site feed, site update, at 1440 and 390 | feed and update page, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100, Best Practices 100 | Grep gate pass (`pnpm gate:grep`). Screenshots in `screenshots/phase-1/` reviewed |
| 2026-12-18 | Phase 2 | pass | pass | 370/370 pass (adds workflow table and role matrix, publishing services: bulk on 100 items, product delete rules, scheduler idempotency and reschedule, public visibility, taxonomy counts) | 35/35 pass (adds the review-to-schedule flow with two people, keyboard list and reorder, collections, audit) | 0 serious/critical on settings, updates list, editor review states, history, schedule dialog, categories, collections, products, tags, audit, not-found, at 1440 and 390 (dialogs at 1440) | feed and update page, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100, Best Practices 96 (favicon 404) | Grep gate pass. Screenshots in `screenshots/phase-2/` reviewed |
