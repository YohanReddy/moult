# Progress

Update at every milestone. Be accurate, not optimistic.

## Status
- Current phase: Phase 6 (billing, analytics, AI) complete. Not launched, and not ready to: see `docs/launch-checklist.md`.
- Phase 0 accepted 2026-12-18. Phase 1 accepted 2026-12-18. Phase 2 accepted 2026-12-19. Phase 3 accepted 2026-12-22. Phase 6 accepted 2026-12-22.
- Last full quality gate run: 2026-12-22 (Phase 6, all gates). Latest run: 2026-12-27 (dashboard layout, all but Lighthouse), see gate log.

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

### Phase 4
- **Packages:** pnpm workspace with `packages/mdx` and `packages/cli` (D38).
- **REST API v1:** updates (with publish, schedule, archive and the rest), products, categories, tags, collections, webhooks, and read-only subscribers. Cursor pagination, one error shape, idempotency keys, per-key rate limits. OpenAPI at `/api/v1/openapi.json`, readable at `/docs/api` (D39 to D42).
- **API keys:** scoped, optional expiry, shown once, last used, revoke. Owners and admins only.
- **Webhooks:** signed deliveries with retries over about a day, delivery log, redeliver, test event, secret rotation, automatic turn-off with an email, private addresses refused (D43, D44).
- **Import and export:** zip round trip with a dry run, a report per file, and skip or replace (D45).
- **CLI:** `validate`, `preview`, `publish` (`--dry-run`, `--draft`), `updates list|publish|unpublish`, with GitHub Actions and generic CI docs (D47).
- **GitHub:** releases and merged pull requests become drafts, with the source shown in the editor (D46).
- **Dashboard:** a Developers section with tabs for API keys, Webhooks, GitHub, and Import and export. The audit log names API keys and GitHub as actors.

### Phase 5
- **Subscribing:** a form on the feed, under every update, on `/subscribe` and in the widget, with product choice. Double opt-in, consent records, rate limits, honeypot, no hint whether an address is known (D48).
- **Leaving:** one-click unsubscribe from the mail app, an unsubscribe page, and a preference page. No login.
- **Email publishing:** sender details and an "email on publish" setting, a per-update switch with the audience count, a test email to yourself, and a confirmation before emailing. Sends resume after a failure without sending twice (D49, D50).
- **Delivery events:** Resend webhook with signature check; bounces and complaints stop further email. Optional open and click tracking for people who agreed (D51).
- **Dashboard:** Subscribers page for owners and admins with search, filters, CSV export and removal, and a Sent emails tab with numbers per update.
- **Widget:** `widget.js` with an unread count, the latest updates and a subscribe form; public `widget.json`; docs at `/docs/widget` (D52).
- **Webhooks:** `subscriber.created` is now sent and offered.

### Phase 6
- **Billing:** Free and Pro in one typed file, checked on the server for products, members, subscribers, domains, API, webhooks, GitHub, AI and the badge. Checkout and customer portal through Dodo, a signed and idempotent webhook as the only writer of subscriptions, a 7-day grace period with an email, and read-only extras after a downgrade. Billing page, marketing home and pricing page (D53 to D56).
- **Analytics:** views, visitors, referrers, countries, devices, searches, subscribers, email and widget numbers, for any period, plus results per update. No cookies; Do Not Track respected; `/docs/privacy` (D57).
- **AI:** draft from notes, rewrite a GitHub draft, rewrite in the workspace's voice, title and summary, category and tags, edit a selection, translate, digest, and links to similar updates. Review panel with a diff, streaming with Stop, History marks AI text. Off by default, Pro only, limited and logged. AI cannot publish (D59 to D61).
- **Local Postgres** moved from 17 to 18 with pgvector (D61).

### After Phase 6
- **Dashboard layout (D62):** grouped sidebar, one-row toolbar on the updates list with filters in a popover, a category column, and a full-height editor with compact details.

## Current implementation
- Updates have a working copy and a published revision. Public routes read only the published revision. Edits to a live update stay private until "Publish changes" (checked by hand and in `tenancy.test.ts`).
- Development email goes to `.data/outbox/` as JSON (D21). Verification and invitation links are read from there.
- Seeded demo: workspace "Halyard" with two products (Halyard Platform, Halyard CLI), categories, tags and versions; five published updates, one in review and one scheduled, at `http://halyard.localhost:3000` (any port works; this machine runs the dev server on 3001 because 3000 is taken). The demo sign-in email and local password are at the top of `src/server/db/seed.ts`.
- Scheduled updates publish when an Inngest job runs (`pnpm jobs:dev` locally, not started by default) or when the dev sweep is called (`POST /api/dev/scheduler`, see README).
- Uploaded files live under `.data/storage/` (local driver).
- Locally, `DOMAINS_DRIVER=local` accepts `*.localhost` custom domains and treats their ownership record as present, so the whole domain flow runs without DNS. Production requires `DOMAINS_DRIVER=vercel` with a token and project id.

## Outstanding work
1. The launch checklist (`docs/launch-checklist.md`). In code: the S3-compatible storage driver and error monitoring.
2. Before the CLI docs are true for customers: publish `@moult/cli` to npm. The docs say `npx @moult/cli`, and the package is still private.
3. A real GitHub App, an Upstash database and an Inngest account, then a run against each.
4. A Resend account with a verified sending domain (and a second one with tracking on, if tracking is wanted), its webhook pointed at `/api/webhooks/resend`, then a real send to Gmail and Outlook inboxes to check rendering, one-click unsubscribe and spam placement.
5. A real custom domain run (`docs/domain-manual-test.md`) once a Vercel project and a test domain exist.

## Architectural decisions
- D17 host routing and the `/sites` folder, D18 auth configuration, D19 request-time 404s in Proxy, D20 local Postgres, D21 dev email outbox, D22 content model and MDX module, D23 Phase 1 dependencies (`docs/decisions.md`).
- D24 workflow and permissions, D25 scheduling with Inngest, D26 uploads, D27 search, D28 cross-workspace integrity, D29 palette, D30 time zones, D31 collections scope (`docs/decisions.md`).
- D32 themes, contrast, custom CSS and CSP, D33 public search and site features, D34 host cache TTL in Proxy, D35 subdirectory hosting, D36 custom domains, D37 redirects and other Phase 3 choices (`docs/decisions.md`).
- D38 packages, D39 REST API, D40 keys and idempotency, D41 OpenAPI, D42 rate limiting, D43 webhooks, D44 outgoing requests and secrets, D45 import and export, D46 GitHub, D47 CLI (`docs/decisions.md`).
- D48 subscribing, D49 sending, D50 email rendering, D51 delivery events and tracking, D52 widget (`docs/decisions.md`).
- D53 plans and access, D54 Dodo SDK, D55 webhook, D56 billing tables, D57 analytics, D58 import and export text, D59 AI rules, D60 provider boundary, D61 similar updates and Postgres 18 (`docs/decisions.md`).

## Known limitations
- Dodo has only been a stand-in: no real checkout, portal or webhook has run. Prices and limits are proposals.
- No real AI model has been called. Quality of the prompts is unknown, and the limit for "similar" is a guess.
- Uploads work on a local disk only, which rules out production on Vercel.
- Country in analytics comes from Vercel's header, so locally it is always unknown.
- `docker compose` with the Postgres 18 image has not been run on this machine, which uses Homebrew.
- The GitHub integration is tested with recorded payloads and a stubbed GitHub. It has not run against a real GitHub App.
- The Upstash limiter has not run against a real database. Tests and development use the in-memory driver.
- Inngest jobs refused to run locally until Phase 4 (D43). Playwright now calls the real job endpoint for the webhook sweep, but no job has run on the Inngest dev server or Inngest Cloud.
- No email has gone through the real Resend API, and no real delivery event has been received. Sending is tested against the dev outbox and a stand-in that follows Resend's documented idempotency rules; events are signed by the tests.
- Emails were checked in Chromium only, not in real mail apps.
- Update emails go out when an Inngest job runs, like webhooks and scheduled updates.
- SCOPE lists a cover image on updates as built. It was never built (DEFERRED.md).
- The CLI does not upload local images. Files need full https image addresses; zip import handles images.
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
| 2026-12-22 | Phase 4 | pass | pass | 726/726 pass, 77 not applicable (API contract, scope and cross-tenant tests per operation, documented examples, webhooks, SSRF, import and export, CLI bundle over HTTP, GitHub) | 48/48 pass (adds key to CLI publish to signed webhook, export and import, GitHub release to draft, audit, docs) | 0 serious/critical on all Developers screens, the editor with a source, the audit log and five docs pages, at 1440 and 390 | default theme feed and update page, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100 | Grep gate pass. Screenshots in `screenshots/phase-4/` reviewed |
| 2026-12-22 | Phase 5 | pass | pass | 755/755 pass, 77 not applicable (adds signed links, consent, sending 230 people exactly once through crashes, lost answers, refusals and parallel runners, delivery events, suppression, subscriber dashboard, isolation) | 58/58 pass (adds subscribe to unsubscribe with and without JavaScript, abuse limits, bounce, CSV export, the widget on another origin) | 0 serious/critical on the subscribe, confirm, unsubscribe and preference pages, both emails, subscribers, sent emails, settings, editor, publish confirmation, widget and its docs, at 1440 and 390 (publish confirmation at 1440) | default theme feed, update page and `/subscribe` with the form showing, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100 | Grep gate pass. Screenshots in `screenshots/phase-5/` reviewed |
| 2026-12-22 | Phase 6 | pass | pass | 844/844 pass, 77 not applicable (adds plan limits, webhook order and replay, grace and downgrade, analytics counts and roll-up, AI gating, logging, injection, never-publish, similar updates) | 79/79 pass (78 in one run, then the AI docs page; adds upgrade to downgrade, analytics from real visits, every AI feature, and one walkthrough from sign-up to analytics) | 0 serious/critical on billing, pricing, analytics, AI settings, review panel, similar updates and docs, at 1440 and 390 | default theme feed, update page and `/subscribe`, 3 runs each, mobile profile: Performance 99–100, Accessibility 100, SEO 100 | Grep gate pass. Run on Postgres 18. Screenshots in `screenshots/phase-6/` reviewed |
| 2026-12-27 | Dashboard layout (D62) | pass | pass | 844/844 pass, 77 not applicable | 80/80 pass (adds filtering and sorting the updates list) | 0 serious/critical in the existing checks, plus the filter popover | not run: public pages unchanged | Grep gate pass. Updates list, editor and sidebar reviewed at 1440, 1100 and 390, light mode |
