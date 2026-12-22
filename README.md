# Moult

Publishing infrastructure for product updates. Specs, decisions and progress live in `moult-docs/` (start with `moult-docs/CLAUDE.md`).

## Requirements
- Node.js 22+ and pnpm
- Postgres 18 with [pgvector](https://github.com/pgvector/pgvector), through Docker (`pnpm dev:up`) or a local install (`brew install postgresql@18 pgvector`)

## Setup
```bash
pnpm install
cp .env.example .env              # then set BETTER_AUTH_SECRET, STORAGE_SIGNING_SECRET and ENCRYPTION_KEY: openssl rand -base64 32
cp .env.example .env.test         # same, with DATABASE_URL pointing at moult_test
pnpm dev:up                       # Postgres in Docker, then migrations for both databases
pnpm db:seed                      # optional demo workspace "Halyard"
pnpm dev
```

Without Docker, create the role and databases from `scripts/postgres-init.sql` in your own Postgres, as a superuser, then run `pnpm db:migrate && pnpm db:migrate:test`. The app role must not be a superuser: row level security does not apply to superusers.

- Dashboard: http://localhost:3000
- Public changelogs: http://&lt;workspace-slug&gt;.localhost:3000 (the seed creates http://halyard.localhost:3000)
- Emails in development are written to `.data/outbox/` as JSON, including verification links.
- Demo sign-in after seeding: see the top of `src/server/db/seed.ts`.
- Uploaded images are stored under `.data/storage/` by the local storage driver.

### Jobs
Scheduled updates, webhook deliveries and update emails are sent by Inngest jobs (`src/server/jobs`). To run them locally, start the Inngest dev server next to `pnpm dev`:

```bash
pnpm jobs:dev
```

Set `PORT` if the app is not on 3000. Without the dev server, scheduling still saves, and webhook deliveries and update emails wait; nothing goes out until a job runs. Test events, Redeliver, test emails and confirmation emails send right away. To publish due updates by hand (or from a test, with any clock), call the development-only sweep:

```bash
curl -X POST localhost:3000/api/dev/scheduler -H 'content-type: application/json' -d '{"now":"2026-12-20T15:01:00Z"}'
```

### Custom domains and subdirectory hosting
Locally, `DOMAINS_DRIVER=local` (the default outside production) accepts any `*.localhost` custom domain, for example `updates.halyard.localhost`, and skips DNS, so the whole flow on the Domains page works offline. Production needs `DOMAINS_DRIVER=vercel` with `VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID`. For a real domain, follow `moult-docs/docs/domain-manual-test.md`.

Subdirectory hosting is set on the same page. The customer forwards `<path>/*` and `/_moult/*` to the site's Moult address; recipes are at `/docs/guides/subdirectory`. Host changes take up to 30 seconds to apply, because Proxy caches host lookups.

### Email and the widget
People can subscribe once Settings, Email has a sender name, reply-to and postal address. Locally every email lands in `.data/outbox/`.

Production needs `EMAIL_TRANSPORT=resend` with `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`. Add a Resend webhook at `<APP_URL>/api/webhooks/resend` for the delivered, bounced, complained, failed, suppressed, opened and clicked events. Open and click tracking also needs `EMAIL_FROM_TRACKED`, a sender on a second Resend domain with tracking on; without it the setting is hidden.

To try the widget, put `<script src="http://halyard.localhost:3000/widget.js" async></script>` on any local page. Options are at `/docs/widget`.

### Billing
Without the `DODO_PAYMENTS_*` variables, every workspace outside production has every Pro feature. `.env.test` needs any values for `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY` (starting with `whsec_`) and `DODO_PAYMENTS_PRODUCT_PRO`, because the tests check the limits. Setup and going live: `moult-docs/docs/billing-runbook.md`.

### AI
Set `AI_MODEL` (and `AI_EMBEDDING_MODEL` for links to similar updates) with an `AI_GATEWAY_API_KEY`, then turn AI on in Settings. Without `AI_MODEL`, AI appears nowhere. Tests never call a real model.

### Developer platform
The dashboard's Developers section has API keys, webhooks, GitHub, and import and export. Docs are at `/docs/api`, `/docs/webhooks`, `/docs/cli`, `/docs/github` and `/docs/files`.

- To send webhooks to a server on your machine, set `WEBHOOKS_ALLOW_PRIVATE=true`.
- The GitHub tab needs a GitHub App; its settings are listed at `/docs/github`.
- Production needs `RATELIMIT_DRIVER=upstash` with its URL and token.

The CLI lives in `packages/cli` and is not on npm yet. Build it and point it at your local server:

```bash
pnpm cli:build
```

```bash
MOULT_API_URL=http://localhost:3000 MOULT_API_KEY=<key> node packages/cli/dist/moult.mjs publish changelog --dry-run
```

## Layout
- `src/`: the app
- `packages/mdx`: the content format, shared by the app and the CLI
- `packages/cli`: the `moult` command
- `moult-docs/`: scope, decisions, progress

## Checks
| Command | What it runs |
|---|---|
| `pnpm typecheck` | Route type generation, then `tsc` |
| `pnpm lint` | ESLint, including token and data-access rules |
| `pnpm test` | Vitest: MDX round-trip corpus, tokens, workflow and role matrix, cross-tenant isolation, publishing services, REST API, webhooks, import and export, GitHub, CLI, subscribing, sending and delivery events, billing, analytics, AI (needs `moult_test`) |
| `pnpm e2e` | Playwright against the dev server: screenshots, axe, signup-to-live, review-to-schedule, appearance, search, redirects, custom domain, subdirectory, developer platform, email, widget, billing, analytics and AI flows, and the whole path from sign-up to analytics. `PORT=3001 pnpm e2e` runs it on another port |
| `pnpm lighthouse` | Production build on port 3100, Lighthouse CI on the seeded public site. Pass `--collect.url=...` to check another site |
| `pnpm gate:grep` | No TODO, FIXME, placeholder, lorem or mock in `src/` |
