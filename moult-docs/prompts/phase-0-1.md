# Phase 0 and Phase 1

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md` first. Inspect the repository before changing anything. If code exists, preserve useful infrastructure.

## Phase 0: Design spec (stop for review after)

Deliver:
1. `DESIGN.md`: tokens (background, foreground, muted, border, accent, semantic states), type scale, spacing, radius, elevation, motion. Light mode primary, dark mode supported.
2. `/dev/design` route (development only): kitchen sink of every primitive in all states (button, input, select, dialog, dropdown, command menu, table, badge, toast, skeleton, empty state, tabs, tooltip).
3. Two reference screens: the dashboard updates list, and the public default theme feed with one update page.
4. Playwright screenshots at 1440 and 390 widths.

Constraints: follow the Design section of `CLAUDE.md`. No default shadcn look. Customize every primitive to the tokens.

Stop and wait for review.

## Phase 1: Foundation and first vertical slice (stop for review after)

Goal: a new user can sign up, create a workspace, write an update, publish it, and see it live at `slug.moult.site` (locally `slug.localhost`).

Build:
1. Project setup: Next.js 16, TypeScript strict, Tailwind, shadcn customized, Drizzle, Zod-validated env, lint rules from `CLAUDE.md`, `pnpm dev:up`, test setup.
2. Schema and migrations for: users, accounts, sessions (Better Auth), workspaces, workspace_members, invitations, products, updates, update_revisions, categories, domains, themes, assets, audit_logs. Constraints, indexes, timestamps, soft delete only where justified.
3. Tenancy: `withWorkspace(ctx)`, RLS on tenant tables, role checks in services, cross-tenant test suite.
4. Auth: sign up, sign in, email verification, OAuth (GitHub, Google), sign out.
5. Workspace flow: create, switch, settings, invite member, role change. Onboarding steps: create account, create workspace, name the product, choose the changelog URL, pick a theme, write the first update, preview the public site, publish. Get users to a live changelog as fast as possible and hide advanced features until they need them.
6. Application shell: sidebar, workspace switcher, command menu, breadcrumbs, empty states, skeletons, toasts.
7. Updates: list, create, edit with the real editor (visual + source modes), autosave, revision history, preview, publish, unpublish. MDX validation pipeline with allowlisted components and fixture round-trip tests.
8. Public site: `proxy.ts` tenant resolution for `*.moult.site` (and `*.localhost` in dev), default theme, feed, update page, RSS, sitemap, Open Graph, `"use cache"` with tag invalidation on publish. Drafts never leak.
9. Dev seed per `CLAUDE.md`.
10. `PROGRESS.md`, `DEFERRED.md`, and a short README with setup steps.

Acceptance:
- Playwright e2e: signup to live public page, end to end.
- Cross-tenant tests prove workspace A cannot read or write workspace B data via services and API.
- Draft updates return 404 on public routes and do not appear in RSS or sitemap.
- All quality gates in `CLAUDE.md` pass, including Lighthouse CI on the public feed and update page.
- Screenshots at 1440 and 390 reviewed.

Do not start billing, API, webhooks, GitHub, subscribers, analytics, or AI in this phase.

Stop and wait for review.

## Later phases (separate prompts in `prompts/`)

- `phase-2.md`: products, categories, tags, collections, status workflow, scheduling, bulk actions, revisions.
- `phase-3.md`: themes, public site features, SEO and feeds, custom domains, subdirectory hosting.
- `phase-4.md`: REST API, keys, webhooks, import and export, CLI, GitHub.
- `phase-5.md`: subscribers, double opt-in, email publishing, widget.
- `phase-6.md`: Dodo billing, analytics, AI.
