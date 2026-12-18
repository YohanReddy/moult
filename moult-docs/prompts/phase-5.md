# Phase 5: Distribution

Read `CLAUDE.md`, `SCOPE.md`, `docs/decisions.md`, `PROGRESS.md` first.

## Prerequisite
Phase 4 accepted.

## Goal
Publishing reaches people beyond the website: email subscribers and in-app widgets, with consent and deliverability handled correctly.

## Build

1. **Subscriber model**
   - `subscribers`: email (unique per workspace, case-insensitive), status (pending, active, unsubscribed, bounced, complained), timestamps.
   - `subscription_preferences`: all products or selected products.
   - `consent_records`: timestamp, hashed IP, source (page or widget), consent text version, privacy policy version.
2. **Subscribe flow** (public site and widget)
   - Form posts to a rate-limited endpoint (per IP and per email), honeypot field, Zod validated.
   - Creates a pending subscriber and sends a verification email with a signed, expiring token. Response never reveals whether the email already exists.
   - Confirm page activates the subscriber, stores consent, and emits `subscriber.created` to webhooks.
   - Product selection in the form when the workspace has more than one public product.
3. **Unsubscribe and preferences**
   - Signed token links, no login. Preference page to change products or unsubscribe.
   - One-click unsubscribe endpoint supporting the `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
4. **Email publishing**
   - Workspace setting to email subscribers on publish, with a per-update override toggle in the editor (default from the setting).
   - Email is only enabled once the workspace has set a sender name, reply-to address, and a physical postal address (required in every email footer for compliance).
   - Template with React Email: update title, summary, cover, rendered content, "view online" link, unsubscribe and preferences links, footer. Plain-text alternative. Rendered from the validated MDX AST, no raw HTML.
   - Fan-out job: batches through Resend, per-recipient idempotency key, resumable after failure, never sends twice for the same update and subscriber. Only active subscribers matching the update's product.
   - Sending domain: Moult's verified shared domain with the workspace name as the From name. Custom sender domains are Deferred.
   - "Send test email to me" in the editor.
5. **Delivery status**: Resend webhook receiver with signature verification. Record delivered, bounced, complained, and (when tracking is on) opened and clicked per recipient. Bounces and complaints automatically suppress the subscriber. Open and click tracking is a workspace setting, default off, with the consent text disclosing it when on.
6. **Subscribers dashboard**: list, search, filter by status and product, CSV export, remove (hard delete for erasure requests), per-update send stats (sent, delivered, bounced, and tracked opens and clicks when enabled). No import in v1 (consent cannot be proven).
7. **In-app widget** (Foundation)
   - Public cached JSON endpoint for latest published updates (CORS open for GET).
   - One script tag, `widget.js`, that renders a launcher with an unread indicator (last-seen stored in `localStorage`) and a popover list. Rendered in a shadow DOM, themed from the workspace theme.
   - Accessible: focus management, Escape to close, labeled controls, reduced-motion respected.
   - The widget emits no analytics in this phase. Phase 6 adds `widget_open` and `widget_click` together with the collect endpoint.
   - Docs page with install snippet, options, and a React usage example.
8. **Notifications**: generic webhooks from Phase 4 are the distribution hook. No Slack in v1.

## Acceptance
- Playwright: subscribe, receive verification email in Mailpit, confirm, publish an update, receive the email, unsubscribe via one-click and via the preference page.
- Deliverability checks: headers present, plain text part present, footer address present, no raw HTML from MDX.
- Idempotency: fan-out interrupted midway and rerun sends each recipient exactly once.
- Abuse tests: rate limit trips, honeypot blocks, token tamper and expiry rejected, enumeration not possible.
- Suppression tests: bounce and complaint webhooks stop future sends.
- Widget: axe clean, works with the keyboard, no style leakage into or out of the host page.
- All quality gates in `CLAUDE.md` pass.

## Out of scope
Plan limits on subscribers (Phase 6). Widget analytics events (Phase 6). Custom sender domains, Slack (Deferred).
