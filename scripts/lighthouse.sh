#!/usr/bin/env bash
# Builds and serves a production bundle on port 3100, then runs Lighthouse CI against the
# seeded public changelog. Production refuses the dev email outbox, so this run selects
# Resend with a key that is never used: public pages send no email. Production also requires
# Inngest keys; public pages send no job events, so placeholders that are never used serve.
set -euo pipefail
export PORT=3100
export APP_URL="http://localhost:${PORT}"
export BETTER_AUTH_URL="http://localhost:${PORT}"
export SITES_DOMAIN="localhost:${PORT}"
export EMAIL_TRANSPORT=resend
export RESEND_API_KEY=unused-public-pages-send-no-email
export RESEND_WEBHOOK_SECRET=unused-public-pages-receive-no-events
export INNGEST_EVENT_KEY=unused-public-pages-send-no-events
export INNGEST_SIGNING_KEY=signkey-prod-unused-public-pages-send-no-events
# Public pages never add domains; the build only needs a valid domains driver.
export DOMAINS_DRIVER=vercel VERCEL_API_TOKEN=unused-public-pages-add-no-domains VERCEL_PROJECT_ID=unused
# Public pages count no API requests and read no stored secrets; the build only needs valid settings.
export RATELIMIT_DRIVER=upstash UPSTASH_REDIS_REST_URL=https://unused.invalid UPSTASH_REDIS_REST_TOKEN=unused
export ENCRYPTION_KEY="${ENCRYPTION_KEY:-unused-public-pages-read-no-stored-secrets}"
# Public pages take no payments.
export DODO_PAYMENTS_API_KEY=unused DODO_PAYMENTS_WEBHOOK_KEY=whsec_dW51c2Vk DODO_PAYMENTS_PRODUCT_PRO=unused
pnpm build
pnpm exec lhci autorun "$@"
