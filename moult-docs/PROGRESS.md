# Progress

Update at every milestone. Be accurate, not optimistic.

## Status
- Current phase: Phase 1 (foundation slice) complete, **awaiting review**. Phase 2 not started.
- Phase 0 accepted 2026-12-18.
- Last quality gate run: 2026-12-18 (Phase 1, all gates, see gate log).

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

## Current implementation
- Updates have a working copy and a published revision. Public routes read only the published revision. Edits to a live update stay private until "Publish changes" (checked by hand and in `tenancy.test.ts`).
- Development email goes to `.data/outbox/` as JSON (D21). Verification and invitation links are read from there.
- Seeded demo: workspace "Halyard", four published updates and one draft, at `http://halyard.localhost:3000`. The demo sign-in email and local password are at the top of `src/server/db/seed.ts`.

## Outstanding work
1. Review of Phase 1.
2. Phase 2 per `prompts/phase-2.md` after acceptance.

## Architectural decisions
- D17 host routing and the `/sites` folder, D18 auth configuration, D19 request-time 404s in Proxy, D20 local Postgres, D21 dev email outbox, D22 content model and MDX module, D23 Phase 1 dependencies (`docs/decisions.md`).

## Known limitations
- OAuth (GitHub, Google) is wired but untested against the real providers: no client ids exist yet.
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
