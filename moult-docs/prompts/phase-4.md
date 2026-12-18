# Phase 4: Developer platform

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md`, `PROGRESS.md` first.

## Prerequisite
Phase 3 accepted.

## Goal
Developers can publish and manage content from code and CI, receive signed events, connect GitHub, and leave Moult with all their content.

## Build

1. **Monorepo step (the one structural change)**: convert to a pnpm workspace. Extract `packages/mdx` (parser, validator, import and export helpers, shared by app and CLI) and add `packages/cli`. Keep the app where it is. Record in `docs/decisions.md`.
2. **REST API v1** under `/api/v1`
   - Resources: updates, products, categories, tags, collections. Read-only: subscribers (count and list, scoped).
   - Zod request and response contracts are the single source of truth. Generate OpenAPI from them with the lightest maintained approach and note the choice.
   - Cursor pagination, consistent error shape, `Idempotency-Key` on create and publish.
   - Publishing through the API goes through the same service functions as the dashboard.
3. **API keys**: workspace-scoped, created by Owner and Admin. Format `moult_live_` plus 32 random bytes. Store a SHA-256 hash and a short display prefix, show the full key once. Scopes (for example `updates:read`, `updates:write`, `products:read`, `webhooks:manage`), optional expiry, last-used timestamp, revoke. Every API call is authorized by scope and workspace on the server.
4. **API rate limiting**: per key, via the ratelimit interface, with standard rate-limit headers and a `429` shape.
5. **API docs**: rendered at `/docs/api` from the OpenAPI document, with copyable curl examples. Authored examples must be tested against the real handlers.
6. **Webhooks**
   - Endpoints: URL (HTTPS only), event subscriptions, enabled flag, signing secret (shown once, rotatable).
   - Events: `update.created`, `update.updated`, `update.published`, `update.scheduled`, `update.archived`, `subscriber.created` (emitted in Phase 5, defined and documented now).
   - Signing: HMAC-SHA256 following the Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Document verification with code samples.
   - Delivery through Inngest: exponential backoff, about 8 attempts over roughly 24 hours, idempotent per delivery id.
   - Delivery log: status, attempt count, response code and truncated body, duration. Redeliver button. Auto-disable an endpoint after sustained failures and tell Owner and Admin.
   - SSRF protection: resolve and block private, loopback, and link-local addresses at delivery time, no redirects followed to blocked targets, short timeouts, response size cap.
   - "Send test event" button.
7. **Import and export**
   - Export: zip of `.mdx` files with frontmatter (title, slug, summary, product, category, tags, version, release date, status, author) plus an `assets/` folder and a manifest. Whole workspace or one product.
   - Import: dry-run first with a per-file report, then apply. Uses the same MDX validation pipeline. Preserves slugs and dates. Conflicts (same slug) are resolved by the user's choice: skip or update.
   - Round-trip test: export then import into an empty workspace reproduces identical content.
8. **CLI** (`moult`, Foundation)
   - Auth via `MOULT_API_KEY` (and `--api-url` for non-default environments).
   - `moult validate <dir>`: runs the shared validator locally, exits non-zero on error.
   - `moult preview <dir>`: local preview using the real renderer and default theme.
   - `moult publish <dir>`: upserts by slug, idempotent, supports `--dry-run` and `--draft`.
   - `moult updates list|publish|unpublish`.
   - Docs page with a GitHub Actions example and a generic CI example.
9. **GitHub integration** (Foundation)
   - GitHub App, not an OAuth app. Install flow, repository selection, map a repo to a product.
   - Webhook receiver verifies `X-Hub-Signature-256`, dedupes on delivery id.
   - Events handled: release published, pull request merged.
   - Result: a draft update containing the cleaned PR title and body, with source metadata (repo, PR or release number, URL, commit SHA) stored and shown in the editor. Never publishes anything.
   - Phase 6 adds the AI rewrite button on these drafts.

## Acceptance
- Contract tests: every endpoint validates inputs and outputs against its Zod schema. Scope and cross-tenant tests for every endpoint.
- API key tests: shown once, hash only in DB, revoked keys fail immediately, expired keys fail.
- Webhook tests: signature verification (valid, tampered, stale timestamp), retry schedule, idempotency, SSRF blocklist, auto-disable.
- Import and export round trip. Malformed and hostile MDX in an import is rejected per file with a clear message.
- CLI tested end to end against a local server in CI.
- GitHub flow tested with recorded webhook payload fixtures (signature included).
- All quality gates in `CLAUDE.md` pass.

## Out of scope
Slack and other notification integrations (Deferred). AI-generated drafts (Phase 6). Plan gating (Phase 6).
