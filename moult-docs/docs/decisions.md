# Decisions

Short ADRs. Deviate only by adding a new entry with a reason.

## D1. Content is MDX text, restricted
Canonical store is an MDX string per revision. Gives clean text diffs, trivial export, CLI-friendly files, and portability. Allowed components: Callout, Image, Video, CodeBlock, Tabs (add only with a reason). Parsed with remark, validated as an AST, never evaluated.

## D2. Editor: Tiptap visual mode + Monaco source mode
Modeled on Mintlify's editor: a visual mode with a `/` component menu and a source mode on one file. Mintlify's blog states its Markdown mode is Monaco-based. Tiptap sits on ProseMirror and supports custom node views for our components. Monaco is lazy loaded and never ships to public sites. Source mode features: line numbers, frontmatter at top, `<` suggests allowlisted components, Cmd+S formats, Cmd+Shift+S toggles modes (choice remembered per user), confirm prompt when one edit changes more than 10,000 characters. Gate: lossless round trip on a fixture corpus. Fallback if Monaco bundle size hurts: CodeMirror 6 (same MDX contract).

## D3. Auth: Better Auth
Auth.js is now maintained by the Better Auth team, which recommends Better Auth for new projects. Auth.js also needs care on Next 16 (`proxy` export). Better Auth handles sessions, OAuth, email verification, passwords. Workspace membership and roles are ours.

## D4. Jobs: Inngest behind `src/server/jobs`
Workloads are short, multi-step, event-driven, and run on Vercel serverless: scheduled publishing, email fan-out, webhook retries, GitHub events, domain polling. Handlers are idempotent functions taking typed payloads. Inngest is only the trigger adapter. Revisit (Trigger.dev, Apache 2.0, self-hostable) if self-hosting enters scope or a long-running workload appears.

## D5. Tenancy: scoped data layer + RLS
`withWorkspace(ctx)` is the only way to query tenant tables. RLS as defense in depth via transaction-local `set_config('app.workspace_id', ...)`. A cross-tenant test suite is a hard gate every milestone.

## D6. Public sites on a separate registrable domain
Tenant sites live on `moult.site`, apps on the main domain. Cookies and sessions cannot leak across origins. Custom CSS runs under a strict CSP.

## D7. Hosting: Vercel (final)
Vercel runs the app and public sites. Cloudflare is used only for R2 storage. Reasons: first-class support for Next 16 (Cache Components, `proxy.ts`), a documented multi-tenant domain API, and Pro allows unlimited custom domains. `moult.site` must use Vercel nameservers, because Vercel requires them to issue the wildcard certificate for `*.moult.site`. Wildcard certs cover one subdomain level only, so tenant sites are `slug.moult.site`, never deeper. Cloudflare for SaaS stays the escape hatch if domain volume or cost becomes a problem (100 hostnames included, then $0.10 each per month, with the Vercel deployment as fallback origin).
Wildcard `*.moult.site`. `proxy.ts` resolves host to tenant (cached, tag-invalidated) and rewrites to `/_sites/[tenantKey]`. Custom domains use the Vercel Domains API for add, verify, SSL. A job polls status into `domains`. Subdirectory hosting is a documented rewrite recipe (Next, Vercel, Cloudflare, nginx) with canonical URLs on the customer path. Escape hatch if domain limits bite: Cloudflare for SaaS.

## D8. Payments: Dodo Payments
Merchant of record. Official `@dodopayments/nextjs` adapter (supports Next 14 to 16) provides Checkout, CustomerPortal, and Webhooks route handlers. Use checkout sessions (dynamic checkout is deprecated). Webhook signing secret in `DODO_PAYMENTS_WEBHOOK_KEY`. Environment switch via `DODO_PAYMENTS_ENVIRONMENT` (`test_mode` or `live_mode`). Our webhook layer: verify signature, dedupe on event id, upsert `subscriptions`, revalidate entitlements. Nothing else writes subscription state.

## D9. Email, storage, rate limits
Resend for email (React Email templates). Storage interface with R2 default and MinIO in dev. Upstash Ratelimit behind an interface, with an in-memory adapter for dev and tests only.

## D10. Subscriber compliance
Double opt-in with stored consent. One-click unsubscribe plus `List-Unsubscribe` headers. Honeypot on forms. Turnstile is not added unless real abuse appears.

## D11. Performance and accessibility budgets
Public pages are cached with `"use cache"` and tag invalidation on publish. CI gates: Lighthouse Performance >= 90 (target 95), Accessibility >= 95, SEO >= 95 on the default theme. axe in Playwright with zero serious or critical violations. Target WCAG 2.2 AA everywhere, including the dashboard.

## D12. Design system
`DESIGN.md` is produced in Phase 0 and reviewed once. After that, tokens are law. Raw hex and arbitrary Tailwind values outside the tokens file fail lint.

## D13. Analytics
First-party events table, written by a lightweight server endpoint with bot filtering and hashed visitor ids (no raw IP storage). Dashboards show only what was recorded.

## D14. AI
Vercel AI SDK, provider by env. Outputs land as drafts with a "generated" source marker. No code path publishes AI output without an explicit human action. Workspace-level setting controls whether AI features are on.

## D15. UI dependencies (Phase 0)
- `radix-ui` (unified package): behavior and accessibility for dialog, alert dialog, dropdown, select, tabs, tooltip, checkbox, switch, label, slot. It is what shadcn/ui builds on; we hand-style every primitive to our tokens instead of copying shadcn's default styles.
- `cmdk`: command menu filtering and keyboard model. Rendered inside our Radix dialog.
- `sonner`: toasts, used unstyled and themed with tokens.
- `clsx` + `tailwind-merge`: class composition so callers can override primitive classes predictably. `tailwind-merge` is extended with our custom type scale.
- `lucide-react`: icons (already in the stack).
- `@playwright/test` + `@axe-core/playwright`: screenshots and accessibility checks (already in the stack).
Not added: `class-variance-authority` (variant maps are plain objects), any theme provider library (a class on `<html>` is enough).

## D16. Token enforcement
The Tailwind theme resets colors, fonts, type scale, radii, shadows and animations to `initial`, then defines only Moult tokens, so off-token utilities do not compile. ESLint `no-restricted-syntax` rejects hex literals and arbitrary Tailwind values in `src/` outside `src/lib/tokens`. Arbitrary variants (`data-[state=open]:`, `[&_svg]:`) and CSS variable shorthands for Radix-provided sizes (`w-(--radix-select-trigger-width)`) stay allowed.

## D17. Host routing and the `/sites` route folder (Phase 1)
`src/proxy.ts` sends the app host (`APP_URL`) straight through. `<slug>.<SITES_DOMAIN>` rewrites to `/sites/<slug>`, and any other host rewrites to `/sites/<hostname>` for custom domains (Phase 3). Slugs never contain dots and hostnames always do, so the two kinds of key never collide. `/sites/*` on the app host returns 404, so site routes are reachable only through a site host.
Deviation from CLAUDE.md: the route folder is `sites/[tenantKey]`, not `_sites/[tenantKey]`. Underscore folders are private in the App Router, and the `%5F` escape breaks Next's route type generation. `typecheck` runs `next typegen` first so route types never drift.

## D18. Auth configuration (Phase 1)
Better Auth with email and password, verification required before sign-in, and the `nextCookies` plugin so Server Actions can set the session. GitHub and Google are on only when both their env values are set, and their buttons appear only then. Better Auth's built-in limiter (20 requests per minute per IP on auth routes) covers sign-in and sign-up for now. It keeps counts in process memory, so it is per instance. The shared Upstash limiter behind `src/server/ratelimit` arrives with the first public write endpoints (subscribe, API) in Phase 3 and will take over auth routes then (DEFERRED.md).

## D19. Request-time 404s for public pages come from Proxy (Phase 1)
With Cache Components a page's prerendered shell is sent with `200` before rendering reaches `notFound()`, and Proxy cannot change the status of a rewrite (Next docs: streaming guide, "Status codes"). So `proxy.ts` checks existence first, through `checkSitePage` in `src/server/services/site-routing.ts`: the tenant, and for `/<slug>` a published update with that slug. A miss gets a small self-contained 404 page from Proxy with `noindex` and a link back to the feed. `use cache` has no effect in Proxy, so the check is one or two indexed reads per public page view. Page content itself still comes from the `use cache` site services, tag-invalidated on publish. The pages also call `notFound()` themselves, which covers client-side navigation and is a second line of defense against draft leaks.
Cost to revisit at scale: the per-request reads. Options then are an edge key-value copy of published slugs written on publish, or `generateStaticParams` for published slugs.

## D20. Local Postgres (Phase 1)
Postgres 17, either from `docker compose` (`pnpm dev:up`) or a local install (Homebrew on the reference machine). In both, the app connects as `moult`, a role with no SUPERUSER and no BYPASSRLS, because superusers silently skip row level security. `scripts/postgres-init.sql` creates that role and the `moult` and `moult_test` databases. `tenancy.test.ts` asserts the role cannot bypass RLS.

## D21. Email transport in development (Phase 1)
`EMAIL_TRANSPORT=outbox` writes each email as JSON to `.data/outbox/` (gitignored). Tests and Playwright read verification and invitation links from there. Env validation refuses the outbox when `NODE_ENV=production`, so a production build cannot silently drop mail. `pnpm lighthouse` builds for production with the Resend transport and an unused key, since public pages send no email. Mailpit is not needed until Phase 4 sends real templates.

## D22. Content model and MDX module (Phase 1)
- An update row is the working copy. Publishing writes a revision and points `published_revision_id` at it, and public routes read only that revision, so later edits stay private until "Publish changes". Autosave writes the working copy and snapshots a revision at most every 10 minutes. Publish and restore always snapshot.
- The status enum already holds `draft`, `in_review`, `scheduled`, `published` and `archived`, but Phase 1 services only move between `draft` and `published`. Review, scheduling and archive have no UI yet (DEFERRED.md).
- The MDX pipeline lives in `src/lib/mdx`, not `src/server/mdx`. The editor converts between MDX and the visual model in the browser, so parse, validate and stringify must be importable from client code. It is pure (no I/O), and the server re-validates on save and on render.
- Allowlisted component set for Phase 1: `Callout` (`info`, `success`, `warning`, `danger`). Markdown: paragraphs, headings 2 to 4, emphasis, strong, inline code, links (http, https, mailto), images (http, https), lists, blockquotes, code blocks, thematic breaks. The canonical form is `remark-stringify` output; the round-trip corpus in `src/lib/mdx/fixtures` is the gate.

## D23. Phase 1 dependencies
- `drizzle-orm`, `drizzle-kit`, `postgres`: the decided ORM and its driver and migrations. `postgres` (postgres.js) because it supports transaction-local `set_config` cleanly, which RLS needs.
- `better-auth`: decided auth. `zod`: decided validation. `server-only`: build-time guard that server modules never reach client bundles.
- `unified`, `remark-parse`, `remark-mdx`, `remark-stringify`, `mdast-util-mdx-jsx` (types), `@types/mdast`: parse and stringify MDX without evaluating it.
- `@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`: the decided visual editor. `@tiptap/extension-code` separately because inline code must exclude bold and italic, which MDX cannot express inside a code span, and StarterKit's copy cannot be reconfigured that way.
- `monaco-editor`, `@monaco-editor/react`: the decided source editor. Monaco is bundled and served from our origin (`loader.config({ monaco })`), never from a CDN, so the dashboard works under a strict CSP.
- Dev only: `vitest` (decided unit runner), `tsx` (runs the seed script with the `react-server` condition), `dotenv` (loads `.env` and `.env.test` for drizzle-kit and Vitest), `@lhci/cli` (the decided Lighthouse CI).

## D24. Status workflow and permissions (Phase 2)
- Transitions live in one table in `src/lib/workflow.ts` (`nextStatus`): submit, withdraw, request_changes, publish, publish_changes, schedule, unschedule, unpublish, archive, restore. Who may run them lives in `can()` in `src/lib/permissions.ts`. Both are pure and tested as tables: every transition from every status, and every action by every role with review on and off, for draft and for live updates (`src/lib/workflow.test.ts`).
- `requireReview` off: editors do everything except admin-only actions (request changes, products, categories, settings, members, audit). On: editors submit and withdraw, but cannot publish, schedule, unschedule, unpublish, or archive or trash a live (published or scheduled) update. Only admins and the owner request changes, and a change request needs a note, shown to the author as a banner on the draft.
- Services are the boundary: `transitionUpdate` is the one entry point for status changes and checks the table, the permission (with `live`), and the content (a real title and a non-empty body) before anything goes live. The UI calls the same `can()` only to hide controls.
- Revisions snapshot title, summary and content. Product, category, tags, version, release date and author live on the update row, so saving them changes a published update immediately, without "Publish changes". See known limitations in `PROGRESS.md` and the entry in `DEFERRED.md`.

## D25. Scheduling with Inngest (Phase 2)
- Dependency: `inngest` (4.x), the decided job runner. Jobs live behind `src/server/jobs` (`client`, `events`, `dispatch`, `functions`) and are served from `/api/inngest`.
- Scheduling sends `update/scheduled`; `publish-scheduled-update` sleeps until the time, then calls `publishScheduled`, which re-reads the row and publishes only if the update is still scheduled for exactly that time. A reschedule or cancel therefore makes older jobs no-ops, a second run finds it published, and a late run still publishes. Scheduled publishes are audited with no actor.
- A catch-up cron (`publish-due-updates`, every 5 minutes) publishes anything due whose event was lost, and `purge-trash` (daily) hard-deletes updates trashed more than 30 days ago.
- A failed event send is logged and not thrown: the schedule is saved and the cron catches it.
- `POST /api/dev/scheduler { now }` runs the sweep with a given clock. It answers 404 in production. Playwright drives the review-to-schedule flow through it, so tests never wait on real time.
- Production requires `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` (env validation fails otherwise). `pnpm lighthouse` sets unused placeholders, as it does for Resend, because public pages send no events.

## D26. Uploads (Phase 2)
- The storage interface (`src/server/storage`) has one driver so far: `local`, which writes under `.data/storage`. Uploads are presigned: the server issues an HMAC-signed, single-use, short-lived PUT URL for a `staging/` key with a size cap enforced while streaming.
- `completeUpload` sniffs magic bytes (png, jpeg, gif, webp only; SVG refused), reads dimensions from the header, enforces size and dimension limits (content 5 MB and 6000 px, logos 1 MB and 2000 px, 36 megapixels at most), hashes the bytes and stores them under `<workspace>/<sha256>.<ext>`, an immutable, content-addressed key. The staging object is always deleted.
- Objects are served by `/api/storage/o/...` with immutable caching, `nosniff` and a sandboxing CSP. Staging keys are never served.
- The S3-compatible (R2) driver is deferred until there is a bucket to point at (DEFERRED.md). The interface is the seam.

## D27. Search (Phase 2)
Postgres full-text search, no new dependency: a stored generated `tsvector` over title (weight A), summary (B) and content (C) with the `english` configuration, a GIN index, and `websearch_to_tsquery` so people can type quotes and minus signs. Results rank by relevance when a query is present.

## D28. Cross-workspace integrity (Phase 2)
Tables that reference another tenant row use composite foreign keys on `(workspace_id, id)` (updates to their product and category, update tags to updates and tags, collection items to collections and updates). Product logos are checked in the service instead. With RLS this means a row can never point across workspaces even if a service forgets a check. Taxonomy counts in correlated subqueries name their outer table explicitly (`"categories"."id"`): Drizzle renders single-table selects with unqualified columns, which inside a subquery silently bind to the inner table.

## D29. Palette for categories and products (Phase 2)
Category and product colors are names from a fixed token palette (`src/lib/palette.ts`, CSS variables in `tokens.css`), stored as the name, never as hex. Each name has a light and dark value tested for contrast. The color picker is a radio group with arrow-key navigation.

## D30. Time zones (Phase 2)
Each workspace has an IANA time zone (default UTC), used for scheduling and audit times. Conversion uses `Intl` only (`src/lib/timezone.ts`), no date library: in a daylight-saving overlap the earlier instant wins, in a gap the time moves forward. The schedule dialog also shows the time in the viewer's own zone.

## D31. Collections and Phase 2 scope cuts
Collections are dashboard-only this phase, per the phase prompt: ordered with drag or keyboard, no public route. Public collection pages arrived with themes in Phase 3 (D37).

## D32. Themes, contrast and custom CSS (Phase 3)
- One `themes` row per workspace, validated by one Zod schema (`src/lib/theme/schema.ts`) on save and again on read. A field that fails on read falls back to the default instead of breaking the site.
- Fonts: nine curated pairings (`src/lib/theme/fonts.ts`) loaded through `next/font`, so they are self-hosted from our own origin. There is no font URL field. The site stylesheet sets `--site-display` and `--site-body`; the Tailwind `font-site-*` utilities read them with the default pairing as fallback. (Tailwind inlines `@theme inline` values into utilities, so the theme must override a runtime variable, not the theme token itself. Found while checking the production build: before this, headings kept the default serif whatever was chosen.)
- Accent: any hex. `src/lib/tokens/contrast.ts` derives the readable foreground for fills, a text and link shade nudged darker or lighter until it meets 4.5:1 on the page in each scheme, and a warning when the accent is below 3:1 as a fill or border. Unit tested.
- Custom CSS: dependency `postcss`, the standard CSS parser, already in the tree through Tailwind, now a direct dependency because the sanitizer imports it. Input is parsed, never regex-filtered as text. Only `@media`, `@supports` and `@keyframes` are allowed; `url()`, `image-set()`, `expression()`, `javascript:`, `data:`, `behavior`, `-moz-binding`, backslash escapes and `<` are refused; 20 KB limit; every selector is scoped under `[data-moult-theme]`; the output is re-serialized from the checked tree. XSS cases are in `css.test.ts`.
- CSP: public site pages, their 404 and the appearance preview get a per-request nonce policy from Proxy (`src/server/csp.ts`), following the Next.js CSP guide: scripts only from our origin or with the nonce (`strict-dynamic`), styles only from our origin or with the nonce (the theme stylesheet carries it), fonts from our origin, no plugins, `base-uri 'self'`, `frame-ancestors 'none'` (the preview allows the app itself). Images may be any https URL, because update content can embed them. Site pages were already rendered per request (D19), so nonces cost no caching. The Moult badge is always on (Phase 6 gates it by plan).

## D33. Public search and site features (Phase 3)
- Public search uses the D27 Postgres full-text setup over the **published revision** (title, summary, content), not the working copy, so unpublished edits never surface. It is served from `search.json` with prefix matching for as-you-type, and may be cached by the CDN for 60 seconds (public data only). Hidden products, drafts, archived and trashed updates are excluded in the query, as in RSS, sitemap, OG images and related lists (tests in `site.test.ts`).
- Related updates rank by shared product, category and tags. Feed pagination is cursor based with real `rel=next` links that work without JavaScript. Filters and the product feed (`rss.xml?product=`) are URL query parameters.

## D34. Host cache in Proxy is a short TTL, not tags (Phase 3)
The phase prompt asked for host-to-tenant resolution "cached with tags, invalidated on domain change". Proxy is bundled separately from Server Actions, so an in-process cache in Proxy cannot be cleared from an action, and `use cache` tags do not reach it. The host cache is therefore a TTL: 30 seconds for a hit, 5 seconds for a miss, bypassed in tests. A domain or subdirectory change takes effect within 30 seconds. `forgetSite`, which only looked like it invalidated, was removed. Page data behind Proxy is still tag-invalidated. Revisit with a shared cache (Global Config or Redis) if 30 seconds becomes a problem.

## D35. Subdirectory hosting (Phase 3)
- Workspace setting: canonical origin (https, http allowed outside production; no Moult or hosting hosts) and base path (one to three lowercase segments, not `/_moult` or `/_next`). When set, it is the site's canonical location; the subdomain and any custom domain 308 to it. Precedence: subdirectory, then an active custom domain, then the subdomain.
- Assets: `assetPrefix` is the fixed path `/_moult`, not an absolute Moult-owned static host. A customer running their own Next.js app already owns `/_next`, so our files live under `/_moult/_next` and nothing collides; a relative prefix also keeps every request same-origin for the customer's own CSP. The cost is one extra path: customers forward **two** paths, `<basePath>/*` and `/_moult/*`, to their Moult address. The guide says this plainly. Checked in the production build: scripts, styles and fonts all load from `/_moult/_next/static`. (In development, Next serves fonts from `/__nextjs_font` and needs the HMR websocket forwarded; production needs neither.)
- `/docs/guides/subdirectory` gives recipes for Next.js rewrites, `vercel.json` rewrites, a Cloudflare Worker (`redirect: "manual"`) and nginx (`proxy_ssl_server_name`, Host header). All four follow one contract, which Playwright verifies end to end through a local Node reverse proxy (`e2e/subdirectory-proxy.ts`): links, assets, canonical, RSS, sitemap, client navigation and search under `/changelog`. Next.js rewrites forward with `changeOrigin` (checked in Next's source). The Vercel, Worker and nginx recipes have not been run against real services.

## D36. Custom domains (Phase 3)
- Hostnames are normalized (scheme, path and port stripped, punycode), and IPs, bare names, wildcards and Moult or hosting domains are refused. A global unique constraint stops two workspaces claiming one host; a stale claim (pending past 7 days, or failed) gives way to a new claimant. One domain per workspace for now.
- Ownership first: a TXT record at `_moult-verify.<host>` must match a random token before anything is sent to hosting. Then the domain is added through the Vercel Domains API (`src/server/domains/adapters.ts`), and the returned verification and DNS records are stored and shown. States: pending ownership, verifying, active, misconfigured, failed.
- `domain/added` starts an Inngest poll with backoff (1, 2, 5, 10, 30 minutes, then hourly) that gives up after 7 days; a daily job rechecks active domains and emails owners and admins once when one becomes misconfigured. "Check now" runs the same check.
- Adapters: `DOMAINS_DRIVER=vercel` (token and project id required) or `local` (development and tests: `*.localhost` hosts only, refused in production). Unit tests stub DNS and hosting at the adapter boundary; Playwright drives the local driver. A real domain has not been connected yet: `docs/domain-manual-test.md` is the checklist.

## D37. Redirects, collections and other Phase 3 choices
- Renaming a published update's or product's slug records the old slug in `slug_redirects`; Proxy 308s the old address to the new one. Renaming back removes the redirect that would loop.
- Collection pages (`/collections/[slug]`) are public only when they hold at least one public update, in the saved order.
- Tag and collection changes invalidate the site cache, since both appear on public pages.
- Domains and subdirectory settings share the Domains page; Appearance and Domains are visible to owners and admins only.
- Public 404s are still rendered by Proxy (D19), now in the site's accent and name with a link home, under the same CSP.
- The grep gate matches whole words, so words like "Mastodon" no longer trip it.
- e2e: sign-up retries after Better Auth's per-address limit, because parallel workers share one address.

