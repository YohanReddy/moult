# Launch checklist

What has to be true before customers use Moult. Nothing here has been done yet: every outside service has only been tested with stand-ins.

## 1. Blockers in the code
- [ ] **File storage.** Only the local disk driver exists, and a Vercel function's disk does not last. Logos and images would be lost. Build the S3-compatible driver (DEFERRED.md) before the first real upload.
- [ ] **CLI on npm.** The docs say `npx @moult/cli`, and the package is private. Publish it, or take it out of the docs.
- [ ] **Error monitoring.** Errors go to the server log only. Choose a service and connect it (section 8).

## 2. Business decisions
- [ ] Prices and limits in `src/server/billing/plans.ts`. $29 a month and the limits are proposals.
- [ ] Terms of service and privacy policy, with a data processing agreement for customers. The marketing site links to none yet.
- [ ] A support address that someone reads

## 3. Database
- [ ] Postgres 18 with pgvector 0.8 or later at the chosen host. Confirm that the host offers both.
- [ ] Two roles. The app's role is not a superuser and has no `BYPASSRLS`; `select rolsuper, rolbypassrls from pg_roles where rolname = current_user` shows `f, f`.
- [ ] `create extension vector` run once by a role that may, before the first migration
- [ ] `pnpm db:migrate` run against production, before each deploy that needs it
- [ ] A pooled connection that supports transactions with `set_config(..., true)`. Transaction pooling is fine.
- [ ] Database and functions in the same region

### Backups
- [ ] Point-in-time recovery on, with at least 7 days
- [ ] A restore test: restore to a new database, compare row counts per table, start the app against it, open one changelog. Write down how long it took.
- [ ] `ENCRYPTION_KEY` stored outside the host. Without it, a restored backup cannot read webhook secrets.

## 4. Environment variables
Production only. The app checks them at start and lists what is wrong. `.env.example` explains each one.

| Group | Variables |
|---|---|
| Core | `DATABASE_URL`, `APP_URL`, `BETTER_AUTH_URL`, `SITES_DOMAIN=moult.site` |
| Secrets, new for production | `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, `STORAGE_SIGNING_SECRET` |
| Rate limits | `RATELIMIT_DRIVER=upstash`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| Email | `EMAIL_TRANSPORT=resend`, `EMAIL_FROM`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, optional `EMAIL_FROM_TRACKED` |
| Jobs | `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` |
| Domains | `DOMAINS_DRIVER=vercel`, `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` |
| Billing | `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, `DODO_PAYMENTS_PRODUCT_PRO`, `DODO_PAYMENTS_ENVIRONMENT` |
| AI, optional | `AI_MODEL`, `AI_EMBEDDING_MODEL`, and `AI_GATEWAY_API_KEY` outside Vercel |
| GitHub App, optional | `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET` |
| Sign-in, optional | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

- [ ] Never set in production: `DODO_API_STAND_IN`, `AI_GATEWAY_STAND_IN`, `WEBHOOKS_ALLOW_PRIVATE`. The app refuses to start with them.
- [ ] Previews use their own database and Dodo test mode

## 5. Domains and DNS
- [ ] The app domain added to the Vercel project
- [ ] `moult.site` added to the same project, with its **nameservers pointed at Vercel**. A wildcard certificate for `*.moult.site` needs that.
- [ ] `*.moult.site` added, and an unknown name answers 404
- [ ] `moult.site` submitted to the Public Suffix List, so one customer's site cannot set cookies for another. Inclusion takes weeks, so start early.
- [ ] One real custom domain, following `domain-manual-test.md`

## 6. Services
- [ ] **Resend:** sending domain verified (SPF, DKIM), a DMARC record, webhook at `/api/webhooks/resend`. Send to Gmail and Outlook, and check rendering, one-click unsubscribe and spam placement.
- [ ] **Inngest:** both keys set, app synced at `<APP_URL>/api/inngest`, all functions listed. Schedule an update five minutes ahead and see it publish.
- [ ] **Upstash:** in the region of the functions. Send 11 subscribe requests from one address and see the last one refused.
- [ ] **Dodo:** the go-live list in `billing-runbook.md`
- [ ] **AI Gateway:** a monthly budget set. Try each feature with the real model. Tune `SIMILAR_DISTANCE` in `src/server/services/ai.ts` with real updates: 0.3 is a guess.
- [ ] **GitHub App:** the settings at `/docs/github`, then one real release and one real pull request

## 7. Security review
- [ ] All secrets are new, and none is shared with development
- [ ] `pnpm audit --prod` has nothing high or critical
- [ ] The cross-tenant suite passes against a database with the production role settings
- [ ] `/api/dev/scheduler` and `/dev/*` answer 404 in production
- [ ] Response headers on a public site and the app: CSP, `nosniff`, frame rules, HSTS
- [ ] An outside review of sign-in, custom CSS, webhook requests to customer addresses (SSRF) and MDX rendering
- [ ] Two-factor sign-in on Vercel, the database host, Dodo, Resend, Inngest, Upstash and GitHub

## 8. Monitoring and logs
- [ ] An error service that receives server and browser errors. Leave out request bodies: they hold unpublished text and email addresses.
- [ ] Logs kept at least 7 days. Watch for lines that start with `[billing]` and `[ai]`.
- [ ] Alerts for: any 5xx from `/api/webhooks/dodo`, failed Inngest runs, webhook failures in Dodo and Resend, database storage and connections
- [ ] An uptime check on the app and on one public changelog
- [ ] A status page, or a decision to go without one

## 9. Last run
- [ ] Every quality gate on the commit that goes live
- [ ] By hand on production: sign up, buy Pro, publish, get the email, see the visit in Analytics
- [ ] Rollback practised once: promote the previous deployment
