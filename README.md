# Moult

Publishing infrastructure for product updates. Specs, decisions and progress live in `moult-docs/` (start with `moult-docs/CLAUDE.md`).

## Requirements
- Node.js 22+ and pnpm
- Postgres 17, through Docker (`pnpm dev:up`) or a local install

## Setup
```bash
pnpm install
cp .env.example .env              # then set BETTER_AUTH_SECRET and STORAGE_SIGNING_SECRET: openssl rand -base64 32
cp .env.example .env.test         # same, with DATABASE_URL pointing at moult_test
pnpm dev:up                       # Postgres in Docker, then migrations for both databases
pnpm db:seed                      # optional demo workspace "Halyard"
pnpm dev
```

Without Docker, create the role and databases from `scripts/postgres-init.sql` in your own Postgres, then run `pnpm db:migrate && pnpm db:migrate:test`. The app role must not be a superuser: row level security does not apply to superusers.

- Dashboard: http://localhost:3000
- Public changelogs: http://&lt;workspace-slug&gt;.localhost:3000 (the seed creates http://halyard.localhost:3000)
- Emails in development are written to `.data/outbox/` as JSON, including verification links.
- Demo sign-in after seeding: see the top of `src/server/db/seed.ts`.
- Uploaded images are stored under `.data/storage/` by the local storage driver.

### Scheduled publishing
Scheduled updates are published by Inngest jobs (`src/server/jobs`). To run them locally, start the Inngest dev server next to `pnpm dev`:

```bash
pnpm jobs:dev
```

Without it, scheduling still saves; nothing publishes until a job runs. To publish due updates by hand (or from a test, with any clock), call the development-only sweep:

```bash
curl -X POST localhost:3000/api/dev/scheduler -H 'content-type: application/json' -d '{"now":"2026-12-20T15:01:00Z"}'
```

## Checks
| Command | What it runs |
|---|---|
| `pnpm typecheck` | Route type generation, then `tsc` |
| `pnpm lint` | ESLint, including token and data-access rules |
| `pnpm test` | Vitest: MDX round-trip corpus, tokens, workflow and role matrix, cross-tenant isolation, publishing services (needs `moult_test`) |
| `pnpm e2e` | Playwright against the dev server: screenshots, axe, signup-to-live flow, review-to-schedule flow |
| `pnpm lighthouse` | Production build on port 3100, Lighthouse CI on the seeded public site |
| `pnpm gate:grep` | No TODO, FIXME, placeholder, lorem or mock in `src/` |
