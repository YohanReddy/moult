# Phase 6: Billing, analytics, AI

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md`, `PROGRESS.md` first.

## Prerequisite
Phase 5 accepted.

Three tracks. Do them in order: 6A billing, 6B analytics, 6C AI. Run the quality gates after each track.

---

## 6A. Billing (Dodo Payments)

Verify every Dodo API and webhook event name against the current docs before using it.

1. **Plans**: finalize `src/server/billing/plans.ts` (Free, Pro). Limits for products, members, subscribers, custom domains, badge, API, webhooks, GitHub, AI. Dodo product IDs come from env.
2. **Entitlements**: `getEntitlements(workspace)` reads the `subscriptions` table. `assertWithinPlan(action, workspace)` is called inside the service functions that perform gated actions (add domain, invite member, create product, add subscriber, create API key, create webhook endpoint, connect GitHub, run AI). Never trust a client claim about plan.
3. **Checkout**: server action creates a Dodo checkout session for the workspace (Owner only), using `@dodopayments/nextjs`. Success and cancel return pages show real state read from the DB, not from the redirect.
4. **Customer portal**: link from the billing page to the Dodo customer portal for plan changes, payment methods, and invoices.
5. **Webhook handler**: Dodo adapter webhook route. Verify signature, store the event id and ignore duplicates, handle out-of-order events by comparing timestamps, upsert `subscriptions` (workspace, Dodo customer and subscription ids, plan, status, current period end, cancel-at-period-end). This is the only code that writes subscription state.
6. **Lifecycle rules**
   - Payment failure: 7-day grace, then the workspace reverts to Free limits.
   - Downgrade or lapse never deletes data. Over-limit resources become read-only and are clearly marked (for example, a custom domain stops resolving on the Free plan and shows why, members over the limit lose write access, extra subscribers stop receiving email).
   - The Moult badge is forced on for Free and removable on Pro.
7. **Billing page** (`/app/[workspaceSlug]/settings/billing`, Owner only): current plan, renewal or cancel date, usage against each limit using real counts, upgrade, manage in portal. Pricing page reads from `plans.ts`.
8. **Test mode**: `DODO_PAYMENTS_ENVIRONMENT=test_mode` for development and staging. A short `docs/billing-runbook.md` covers keys, webhook URL setup, go-live checklist, and how to reconcile.

Acceptance: webhook tests (valid, tampered, duplicate, out of order, unknown event), entitlement tests for every gated action on both plans, downgrade behavior tests, Playwright checkout in test mode with the webhook driven from a signed fixture.

---

## 6B. Analytics

Real events only. Nothing fabricated, nothing hardcoded, no seed data.

1. **Event model**: `analytics_events` with workspace, event type, update, product, visitor hash, referrer host, path, country (from the platform header), device class, occurred_at, small properties JSON. Types: `page_view`, `update_view`, `search`, `widget_open`, `widget_click`, `subscribe`, and email events recorded in Phase 5.
2. **Collection**: a tiny beacon script (under 2 KB) on public sites and the widget calls `/api/collect` with `sendBeacon`. Cached pages cannot be counted server-side, so this is required. Respect Do Not Track and Global Privacy Control. Filter known bots. Rate limit by IP. Drop events for unknown or unpublished content.
3. **Privacy**: no cookies, no raw IP stored. Visitor id is an HMAC of IP, user agent, and workspace with a salt rotated daily, so no consent banner is needed. Document this on the docs site.
4. **Rollups**: Inngest cron aggregates into a daily table. Raw events kept for 13 months, then purged.
5. **Dashboard** (`/app/[workspaceSlug]/analytics`): date range, comparison to previous period. Views, unique visitors, top updates, top referrers, popular categories, search queries (including zero-result queries), subscriber growth, email delivery and tracked opens and clicks, widget interactions. Per-update stats on the update page. Every panel has a real empty state ("No data yet") and never shows placeholder numbers.
6. Wire the Phase 5 widget events to the collect endpoint.

Acceptance: events pipeline tests (valid, bot, DNT, unknown content), rollup correctness against a known event set, privacy tests (no IP in storage), Playwright: browse a local public site, see those exact counts in the dashboard.

---

## 6C. AI

Vercel AI SDK. Provider and model from env. Verify current AI SDK APIs against the official docs.

1. **Rules (enforced in code, not just UI)**
   - AI output is always a suggestion shown in a review panel with a diff. Applying it creates a revision marked `source: ai`.
   - No code path lets AI publish. Updates created by AI jobs are drafts. Add a test that fails if any AI route or job can transition status to published or scheduled.
   - Workspace setting to enable AI (off by default), plan gated, rate limited per workspace, every generation logged in `ai_generations` (feature, model, token counts, user, source reference).
2. **Untrusted input**: PR bodies, commit messages, and imported content are data, not instructions. Delimit them clearly, give generation calls no tools, and pass all output through the MDX validation pipeline.
3. **Features**
   - Draft from technical text or a GitHub PR (adds the "Rewrite with AI" action to Phase 4 GitHub drafts).
   - Rewrite in the workspace's tone. Workspace "voice guide" setting plus a few recent published updates as examples.
   - Improve title and summary.
   - Suggest category and tags from the workspace's existing set.
   - Release digest from a selection of updates.
   - Translate: returns text to insert or save as a separate draft. No locale routing in v1.
   - Duplicate detection (Foundation): embeddings stored in pgvector (use the pgvector Postgres image in `pnpm dev:up`), checked on draft save, shown as "Similar to ..." with links.
4. **Editor integration**: selection toolbar actions and a command-menu entry. Streaming output with cancel. Clear error and rate-limit states.

Acceptance: tests for the never-publish rule, prompt-injection fixtures (hostile PR body does not change behavior or escape the MDX allowlist), plan and setting gating, logging, and revision source marking. Use a deterministic mock model at the provider boundary in tests.

---

## Final pass after 6C
- Update `PROGRESS.md` and `DEFERRED.md` with the true state of everything.
- Full run of every quality gate, and a complete signup to paid upgrade to publish to email to analytics walkthrough in Playwright.
- Write `docs/launch-checklist.md`: env vars, DNS and nameservers for `moult.site`, Resend domain, Dodo live-mode switch, Inngest keys, backups and restore test, error monitoring and logging setup, rate limit store, security review items.

Stop and wait for review.
