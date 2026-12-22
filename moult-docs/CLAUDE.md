# Moult

Publishing infrastructure for product updates. "Mintlify for changelogs."
Positioning: Moult. Everything your product ships. One publishing platform.

Read this file first in every session. Then read `SCOPE.md`, `docs/decisions.md`, and `PROGRESS.md`.

## Working rules

1. Quality over feature count. Every feature has a real purpose.
2. No placeholder functionality. If it is not built, it does not exist in the UI. Log it in `DEFERRED.md`.
3. No fake data. No hardcoded analytics. The only synthetic data allowed is the dev-only seed (see Seed).
4. No generic dashboard aesthetics. No gradients, glassmorphism, decorative illustrations, or oversized empty sections.
5. Prefer the simplest architecture that supports the product. No premature microservices, no speculative abstractions, no new dependency without a reason written in `docs/decisions.md`.
6. Business logic lives in `src/server/*` services, never in React components.
7. Make decisions yourself. Ask only when a decision is irreversible and could reasonably go either way.
8. Verify framework APIs against current official docs before using them. Do not rely on remembered patterns.

## Stack (decided, see docs/decisions.md for why)

- Next.js 16.x App Router, React 19, TypeScript strict, Turbopack. Cache Components on (`cacheComponents: true`, `"use cache"`, `cacheTag`, `updateTag` / `revalidateTag`). Request interception lives in `proxy.ts` (Node runtime), not `middleware.ts`.
- Tailwind CSS (current stable), shadcn/ui customized into our own design system, Lucide icons.
- PostgreSQL 18 with pgvector + Drizzle ORM. Zod at every trust boundary.
- Auth: Better Auth. Workspaces, members, invitations, roles live in our own schema.
- Editor: Tiptap (ProseMirror) visual mode + Monaco source mode over one MDX string.
- Content format: MDX text, restricted to an allowlisted component set.
- Jobs: Inngest behind `src/server/jobs`.
- Email: Resend. Storage: S3-compatible behind `src/server/storage` (R2 default).
- Rate limiting: Upstash Ratelimit behind `src/server/ratelimit`.
- Payments: Dodo Payments via the `dodopayments` SDK (checkout sessions, customer portal, webhooks), see D54.
- AI: Vercel AI SDK, provider configurable by env. AI output is always a draft and never auto-publishes.
- Tests: Vitest (unit), Playwright (e2e, a11y, screenshots), Lighthouse CI.
- Hosting: Vercel.

## Architecture

```
src/
  app/
    (marketing)/          public marketing site
    (app)/app/...         authenticated dashboard
    (sites)/_sites/[tenantKey]/...   public changelogs, reached only via proxy.ts rewrite
    api/                  route handlers: REST v1, webhooks in, RSS, sitemap
  server/
    db/                   schema, migrations, tenant-scoped data access
    services/             updates, products, workspaces, domains, subscribers, billing, analytics
    jobs/                 Inngest adapter + idempotent job handlers
    mdx/                  parse, validate, render, import/export
    auth/ billing/ email/ storage/ ratelimit/ ai/
  components/ui/          design system primitives
  components/...          feature components (small, focused)
  lib/                    shared pure utilities, tokens
```

Rules:
- Every tenant table query goes through `withWorkspace(ctx)`. Raw table access outside `src/server/db` is a lint error.
- Postgres RLS is enabled on tenant tables as defense in depth, using a transaction-local `app.workspace_id`.
- Authorization is enforced on the server in services. Client visibility is never a security boundary.
- Public routes never hardcode hostnames. `proxy.ts` resolves host to tenant via the `domains` table (cached, tag-invalidated) and rewrites to `/_sites/[tenantKey]`.
- Public changelogs are served from a separate registrable domain (`moult.site`) from the app domain.
- Drafts never appear in public routes, RSS, sitemap, search index, or API without an authorized key.
- Server Components by default. `use client` only when interaction requires it.
- Mutations use Server Actions. External APIs use Route Handlers. Invalidate caches explicitly after every mutation.

## Content and MDX safety

- Never evaluate MDX. Parse with remark, validate the AST on save and again on render.
- Reject: ESM, JS expressions, raw HTML, unknown component names, non-allowlisted URL protocols.
- Render from the validated AST through a fixed component map.
- Custom CSS is parsed and sanitized (no `@import`, no external `url()`), scoped to the theme root, served under a strict CSP.
- Visual and source modes must round-trip losslessly. A fixture corpus test is a hard gate.

## Billing

- Dodo Payments is the merchant of record. Use checkout sessions (not the deprecated dynamic checkout).
- Webhooks are signature-verified, idempotent (store event id), and are the only writer of subscription state.
- Plan limits live in one typed file `src/server/billing/plans.ts`. Every limit check goes through `assertWithinPlan()`.
- Never trust a client claim about plan. Read from the `subscriptions` table.

## Distribution rules

- Subscribe uses double opt-in. Store consent (timestamp, IP hash, source, policy version).
- Every email has a one-click unsubscribe link and the `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
- Subscribe, login, API, and webhook-receiving endpoints are rate limited. Subscribe forms include a honeypot field.

## Design

- Tokens are defined once (`src/lib/tokens` + CSS variables). Raw hex values and arbitrary Tailwind values outside the tokens file fail lint.
- Light mode first. Neutral warm-gray scale, one restrained accent, 4px spacing grid, 6px control radius, 10px card radius, 1px low-alpha borders, shadows only on popovers and menus.
- Fonts: Geist Sans and Geist Mono for the app. The public default theme has its own typography.
- Every interactive element works. Skeletons for loading, designed empty states, confirmations for destructive actions, useful errors, toasts.
- Command menu and keyboard navigation in the dashboard.

## Quality gates (definition of done for every milestone)

Run all of these and fix regressions before moving on:

1. `pnpm typecheck` and `pnpm lint` clean. No `any`. No unused exports.
2. `pnpm test` (Vitest) passes, including the cross-tenant isolation suite.
3. `pnpm e2e` (Playwright) passes for the milestone's user workflow.
4. Accessibility: axe has zero serious or critical violations on every new page. Target WCAG 2.2 AA.
5. Lighthouse CI on the public default theme: Performance >= 90 (target 95), Accessibility >= 95, SEO >= 95.
6. Screenshots reviewed at 1440px and 390px widths.
7. Grep gate: no `TODO`, `FIXME`, `placeholder`, `lorem`, or `mock` in `src/` (tests excluded).
8. `PROGRESS.md` and `DEFERRED.md` updated.

## Seed (dev only)

`pnpm db:seed` refuses to run unless `NODE_ENV=development`. It creates a demo workspace with realistic changelog content (real rows, real MDX). It never creates analytics, subscribers' personal data, or billing state. Analytics come from real events produced by browsing locally.

## Local dev

`pnpm dev:up` starts Postgres, Mailpit (email), MinIO (storage), and the Inngest dev server via docker-compose. `.env.example` is validated by Zod at boot. Missing env fails fast with a clear message.

## Review gates

Stop and wait for review after: Phase 0 (design spec), Phase 1 (foundation slice), Phase 2 (core publishing), Phase 3 (public infrastructure), and Phase 6 (before go-live). Phases 4 and 5 run straight through after their quality gates pass. Between gates, work autonomously and do not stop after writing a plan.

Phase prompts live in `prompts/`: `phase-0-1.md`, `phase-2.md`, `phase-3.md`, `phase-4.md`, `phase-5.md`, `phase-6.md`. Do not start a phase until the previous one is accepted. Cut scope into `DEFERRED.md`, never into silent omission.
