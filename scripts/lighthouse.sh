#!/usr/bin/env bash
# Builds and serves a production bundle on port 3100, then runs Lighthouse CI against the
# seeded public changelog. Production refuses the dev email outbox, so this run selects
# Resend with a key that is never used: public pages send no email.
set -euo pipefail
export PORT=3100
export APP_URL="http://localhost:${PORT}"
export BETTER_AUTH_URL="http://localhost:${PORT}"
export SITES_DOMAIN="localhost:${PORT}"
export EMAIL_TRANSPORT=resend
export RESEND_API_KEY=unused-public-pages-send-no-email
pnpm build
pnpm exec lhci autorun "$@"
