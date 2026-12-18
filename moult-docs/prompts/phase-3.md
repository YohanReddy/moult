# Phase 3: Public infrastructure

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md`, `PROGRESS.md` first.

## Prerequisite
Phase 2 accepted.

## Goal
A public changelog that looks like a premium publishing site by default, is fully customizable, discoverable (SEO, search, feeds), and can run on the customer's own domain or under their own path.

## Build

1. **Theme system**
   - One `themes` row per workspace. Zod schema validates everything.
   - Fields: logo (light and dark), favicon, accent color, font family, color mode (light, dark, system), header nav links, footer text and links, social links (fixed set of platforms, URL validated), SEO defaults (title template, description, default OG image).
   - Fonts: a curated list of about eight families bundled with the app. No arbitrary font URLs.
   - Accent color: compute readable foreground automatically, enforce contrast for text use, show a warning in the UI when contrast is low.
   - Moult badge in the footer, always on for now (Phase 6 makes it plan-gated).
2. **Custom CSS**: parse and sanitize (no `@import`, no external `url()`, no `expression`, size limit), scope to the theme root, serve under the strict CSP from `CLAUDE.md`. Include XSS tests.
3. **Appearance page**: form on the left, live preview of the real public renderer on the right using unsaved values (auth-gated preview route, `noindex`, never cached publicly). Save writes the theme and invalidates the tenant cache tag.
4. **Public site features**
   - Search: Postgres full-text search, as-you-type with keyboard navigation, highlighted matches, empty and error states.
   - Filters: product and category as URL query params, shareable.
   - Version navigation: list of versions per product, jump links.
   - Pagination: cursor-based with real links (`rel=next`), progressive enhancement.
   - Related updates: rank by shared product, category, and tags.
   - Collection pages: `/collections/[slug]` honoring custom order.
   - Update page: heading anchors with copy-link, previous and next, themed 404.
5. **SEO and feeds**: per-page metadata, canonical host (custom domain when active, else the subdomain), JSON-LD, dynamic OG image per update via `next/og` using the theme, `sitemap.xml`, `robots.txt`, RSS with autodiscovery, per-product feed via query param. Preview and drafts always `noindex`.
6. **Custom domains**
   - Domains page: add, status, DNS instructions with exact records, check now, remove.
   - Flow: validate hostname (normalize, reject IPs, reject `moult.site`, reject hostnames claimed by another workspace via a global unique constraint). Ownership proof by TXT record (`_moult-verify.<host>`) before anything is added to Vercel. Unverified claims expire after 7 days. Then add through the Vercel Domains API, store returned verification and DNS config, poll with an Inngest job (backoff, give up after 7 days).
   - Statuses: pending ownership, verifying, active, misconfigured, failed. Daily recheck of active domains. Email Owner and Admin when a domain becomes misconfigured.
   - Active custom domain becomes canonical. The moult.site subdomain 308-redirects to it.
   - `proxy.ts` host to tenant resolution cached with tags, invalidated on domain change. Unknown host returns a clean 404. Reserved subdomains blocked at slug creation.
7. **Redirects**: changing an update or product slug records the old slug and 308-redirects to the new one.
8. **Subdirectory hosting** (Foundation)
   - Workspace setting for base path (for example `/updates`) and canonical origin. The renderer generates every link and asset URL correctly under that path.
   - Customers must proxy only the page paths. Set a fixed absolute `assetPrefix` pointing at a Moult-owned static host if Next 16 on Vercel supports it cleanly. If not, document the one extra path to proxy and say so plainly. Record the result as a new entry in `docs/decisions.md`.
   - Write `/docs/guides/subdirectory` with tested recipes for Next rewrites, Vercel rewrites, a Cloudflare Worker, and nginx.

## Acceptance
- Lighthouse CI passes on the default theme and on a heavily customized theme (feed and update page).
- Contrast logic unit tested. Custom CSS and theme XSS tests pass.
- Domain flow tested with the Vercel API stubbed at the adapter boundary. Add a manual checklist `docs/domain-manual-test.md` for a real domain run.
- Playwright: customize theme, preview, save, see it live. Subdirectory test against a local reverse proxy.
- Drafts, archived, and trashed content never appear in search, sitemap, RSS, OG routes, or related lists.
- Slug rename redirect works for both updates and products.
- All quality gates in `CLAUDE.md` pass.

## Out of scope
Plan gating of domains and badge (Phase 6). Analytics tracking (Phase 6). Subscribe form behavior (Phase 5), though the header may reserve a slot for it.

Stop and wait for review.
