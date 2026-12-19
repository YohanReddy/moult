# Progress

Update at every milestone. Be accurate, not optimistic.

## Status
- Current phase: Phase 3 (public infrastructure) complete, **awaiting review**. Phase 4 not started.
- Phase 0 accepted 2026-12-18. Phase 1 accepted 2026-12-18. Phase 2 accepted 2026-12-19.
- Last quality gate run: 2026-12-19 (Phase 3, all gates, see gate log).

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

### Phase 3
- **Themes:** one validated theme per workspace: light and dark logos, favicon, accent color with automatic readable foreground and a low-contrast warning, nine bundled font pairings, color mode, header links, footer text and links, social links, SEO defaults (title template, description, social image). Moult badge always on (D32).
- **Custom CSS:** parsed and sanitized with postcss, scoped to the site root, 20 KB limit, XSS tests. Public pages, their 404 and the preview run under a per-request nonce CSP (D32).
- **Appearance page:** form with a live preview of the real site renderer using unsaved values (auth-gated `/preview` route, `noindex`, never cached), desktop and mobile preview widths, save and discard, unsaved-changes warning. Owners and admins only.
- **Public site:** as-you-type search over published revisions with keyboard navigation and highlighted matches (D33), product and category filters in the URL, versions per product, cursor pagination with `rel=next`, related updates, collection pages in their saved order, heading anchors with copy link, previous and next, themed 404, per-site favicon.
- **SEO and feeds:** per-page metadata, canonical on the site's current address, JSON-LD, Open Graph images per update and per site via `next/og` in the theme, sitemap, robots, RSS with autodiscovery and per-product feeds. Preview is `noindex`.
- **Custom domains:** Domains page with add, status, exact DNS records with copy buttons, check now, remove. TXT ownership proof before hosting, Vercel adapter, Inngest polling with backoff and a daily recheck, misconfiguration emails to owners and admins. An active domain becomes canonical and the subdomain 308s to it (D36).
- **Redirects:** renamed update and product slugs 308 to the new address (D37).
- **Subdirectory hosting:** origin and path setting on the Domains page; every link, asset and feed URL is generated under the path; customers forward `<path>/*` and `/_moult/*`. Guide at `/docs/guides/subdirectory` with Next.js, Vercel, Cloudflare Worker and nginx recipes (D35).

## Current implementation
- Updates have a working copy and a published revision. Public routes read only the published revision. Edits to a live update stay private until "Publish changes" (checked by hand and in `tenancy.test.ts`).
- Development email goes to `.data/outbox/` as JSON (D21). Verification and invitation links are read from there.
- Seeded demo: workspace "Halyard" with two products (Halyard Platform, Halyard CLI), categories, tags and versions; five published updates, one in review and one scheduled, at `http://halyard.localhost:3000` (any port works; this machine runs the dev server on 3001 because 3000 is taken). The demo sign-in email and local password are at the top of `src/server/db/seed.ts`.
- Scheduled updates publish when an Inngest job runs (`pnpm jobs:dev` locally, not started by default) or when the dev sweep is called (`POST /api/dev/scheduler`, see README).
- Uploaded files live under `.data/storage/` (local driver).
- Locally, `DOMAINS_DRIVER=local` accepts `*.localhost` custom domains and treats their ownership record as present, so the whole domain flow runs without DNS. Production requires `DOMAINS_DRIVER=vercel` with a token and project id.

## Outstanding work
1. Review of Phase 3.
2. A real custom domain run (`docs/domain-manual-test.md`) once a Vercel project and a test domain exist.
3. Phase 4 per `prompts/phase-4.md` after acceptance.

## Architectural decisions
- D17 host routing and the `/sites` folder, D18 auth configuration, D19 request-time 404s in Proxy, D20 local Postgres, D21 dev email outbox, D22 content model and MDX module, D23 Phase 1 dependencies (`docs/decisions.md`).
- D24 workflow and permissions, D25 scheduling with Inngest, D26 uploads, D27 search, D28 cross-workspace integrity, D29 palette, D30 time zones, D31 collections scope (`docs/decisions.md`).
- D32 themes, contrast, custom CSS and CSP, D33 public search and site features, D34 host cache TTL in Proxy, D35 subdirectory hosting, D36 custom domains, D37 redirects and other Phase 3 choices (`docs/decisions.md`).

## Known limitations
- OAuth (GitHub, Google) is wired but untested against the real providers: no client ids exist yet.
- Product, category, tags, version and release date are not versioned: changing them on a published update applies to the live page at once, and with review on an editor can change them without approval (D24, DEFERRED.md).
- The Inngest functions are covered through the services they call (`publishing.test.ts`) and the dev sweep; they have not been run against the Inngest dev server or Inngest Cloud on this machine.
- Uploads use the local storage driver only. The R2 driver is deferred (D26).
- Status tab counts on the updates list count the whole workspace, not the current filters.
- In the app, `notFound()` renders the designed not-found screen but the response status is 200, because the streamed shell has already been sent (the same cause as D19). Public site 404s are real (Proxy).
- The dashboard has no favicon yet (public sites do). Browsers log a 404 for `/favicon.ico` on the app host.
- Custom domains have been tested with DNS and Vercel stubbed (unit) and with the local driver (Playwright), not with a real domain or the real Vercel API. The domain poll and daily recheck jobs, like the Phase 2 jobs, have not run on the Inngest dev server or Inngest Cloud.
- Proxy caches host lookups for 30 seconds, so a new custom domain or subdirectory takes up to 30 seconds to take over, and the old address keeps answering until then (D34).
- Subdirectory recipes: the shared contract is tested through a local Node reverse proxy. The Vercel, Cloudflare Worker and nginx recipes have not been run against those services.
- Public search (`search.json`) is not rate limited yet; it reads one indexed query per request and is CDN-cacheable for 60 seconds. The shared limiter is still deferred.
- One custom domain per workspace.
- Proxy runs one or two indexed reads per public page view to decide 404s (D19). Fine for launch; revisit at scale.
- Better Auth's rate limiter is per instance (in memory) until the shared limiter lands (D18).
- The dev server keeps its own in-memory cache. After `pnpm db:seed` against a running dev server, hard-refresh a public page once. Publishing from the dashboard invalidates normally.
- The grep gate matches whole words (so "Mastodon" passes). Exceptions are per line: a line that contains an allowed `placeholder=` attribute is skipped whole.
- Playwright uses a cached older Chromium headless shell via `PW_CHROMIUM_PATH` on this machine; `pnpm exec playwright install chromium` gives the bundled one. Lighthouse used Chrome for Testing via `CHROME_PATH`.
- Lighthouse figures come from a local production build on a laptop against a local database. Production numbers depend on database latency (see D19).

## Gate log
| Date | Milestone | typecheck | lint | unit | e2e | a11y | Lighthouse | Notes |
|---|---|---|---|---|---|---|---|---|
| 2026-12-18 | Phase 0 | pass | pass | n/a | 19/19 pass | 0 serious/critical, all pages, light and dark | not run | Screenshots reviewed at 1440 and 390 |
| 2026-12-18 | Phase 1 | pass | pass | 79/79 pass (MDX corpus, tokens, cross-tenant) | 25/25 pass (Phase 0 + Phase 1 signup-to-live flow) | 0 serious/critical on sign-up, onboarding, updates, editor, settings, site feed, site update, at 1440 and 390 | feed and update page, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100, Best Practices 100 | Grep gate pass (`pnpm gate:grep`). Screenshots in `screenshots/phase-1/` reviewed |
| 2026-12-18 | Phase 2 | pass | pass | 370/370 pass (adds workflow table and role matrix, publishing services: bulk on 100 items, product delete rules, scheduler idempotency and reschedule, public visibility, taxonomy counts) | 35/35 pass (adds the review-to-schedule flow with two people, keyboard list and reorder, collections, audit) | 0 serious/critical on settings, updates list, editor review states, history, schedule dialog, categories, collections, products, tags, audit, not-found, at 1440 and 390 (dialogs at 1440) | feed and update page, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100, Best Practices 96 (favicon 404) | Grep gate pass. Screenshots in `screenshots/phase-2/` reviewed |
| 2026-12-19 | Phase 3 | pass | pass | 456/456 pass (adds contrast, CSS sanitizer and XSS, theme schema and stylesheet, hostname rules, domain flow with stubbed DNS and Vercel, site visibility in search, RSS, sitemap, OG and related, redirects, subdirectory, CSP) | 41/41 pass (adds appearance preview then live, search, slug redirect, custom domain via the local driver, subdirectory through a local reverse proxy, CSP header with no violations) | 0 serious/critical on appearance, domains (pending, active, subdirectory), customized feed and update, search, subdirectory site, at 1440 and 390 | default theme and a customized theme (dark, custom accent, Inter, header and footer links, socials, custom CSS), feed and update page, 3 runs each, mobile profile: Performance 100, Accessibility 100, SEO 100, Best Practices 100 | Grep gate pass. Production build checked: assets and fonts under `/_moult/_next/static`, no CSP violations, preview redirects signed-out visitors. Screenshots in `screenshots/phase-3/` reviewed |
