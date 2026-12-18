# Decisions

Short ADRs. Deviate only by adding a new entry with a reason.

## D1. Content is MDX text, restricted
Canonical store is an MDX string per revision. Gives clean text diffs, trivial export, CLI-friendly files, and portability. Allowed components: Callout, Image, Video, CodeBlock, Tabs (add only with a reason). Parsed with remark, validated as an AST, never evaluated.

## D2. Editor: Tiptap visual mode + Monaco source mode
Modeled on Mintlify's editor: a visual mode with a `/` component menu and a source mode on one file. Mintlify's blog states its Markdown mode is Monaco-based. Tiptap sits on ProseMirror and supports custom node views for our components. Monaco is lazy loaded and never ships to public sites. Source mode features: line numbers, frontmatter at top, `<` suggests allowlisted components, Cmd+S formats, Cmd+Shift+S toggles modes (choice remembered per user), confirm prompt when one edit changes more than 10,000 characters. Gate: lossless round trip on a fixture corpus. Fallback if Monaco bundle size hurts: CodeMirror 6 (same MDX contract).

## D3. Auth: Better Auth
Auth.js is now maintained by the Better Auth team, which recommends Better Auth for new projects. Auth.js also needs care on Next 16 (`proxy` export). Better Auth handles sessions, OAuth, email verification, passwords. Workspace membership and roles are ours.

## D4. Jobs: Inngest behind `src/server/jobs`
Workloads are short, multi-step, event-driven, and run on Vercel serverless: scheduled publishing, email fan-out, webhook retries, GitHub events, domain polling. Handlers are idempotent functions taking typed payloads. Inngest is only the trigger adapter. Revisit (Trigger.dev, Apache 2.0, self-hostable) if self-hosting enters scope or a long-running workload appears.

## D5. Tenancy: scoped data layer + RLS
`withWorkspace(ctx)` is the only way to query tenant tables. RLS as defense in depth via transaction-local `set_config('app.workspace_id', ...)`. A cross-tenant test suite is a hard gate every milestone.

## D6. Public sites on a separate registrable domain
Tenant sites live on `moult.site`, apps on the main domain. Cookies and sessions cannot leak across origins. Custom CSS runs under a strict CSP.

## D7. Hosting: Vercel (final)
Vercel runs the app and public sites. Cloudflare is used only for R2 storage. Reasons: first-class support for Next 16 (Cache Components, `proxy.ts`), a documented multi-tenant domain API, and Pro allows unlimited custom domains. `moult.site` must use Vercel nameservers, because Vercel requires them to issue the wildcard certificate for `*.moult.site`. Wildcard certs cover one subdomain level only, so tenant sites are `slug.moult.site`, never deeper. Cloudflare for SaaS stays the escape hatch if domain volume or cost becomes a problem (100 hostnames included, then $0.10 each per month, with the Vercel deployment as fallback origin).
Wildcard `*.moult.site`. `proxy.ts` resolves host to tenant (cached, tag-invalidated) and rewrites to `/_sites/[tenantKey]`. Custom domains use the Vercel Domains API for add, verify, SSL. A job polls status into `domains`. Subdirectory hosting is a documented rewrite recipe (Next, Vercel, Cloudflare, nginx) with canonical URLs on the customer path. Escape hatch if domain limits bite: Cloudflare for SaaS.

## D8. Payments: Dodo Payments
Merchant of record. Official `@dodopayments/nextjs` adapter (supports Next 14 to 16) provides Checkout, CustomerPortal, and Webhooks route handlers. Use checkout sessions (dynamic checkout is deprecated). Webhook signing secret in `DODO_PAYMENTS_WEBHOOK_KEY`. Environment switch via `DODO_PAYMENTS_ENVIRONMENT` (`test_mode` or `live_mode`). Our webhook layer: verify signature, dedupe on event id, upsert `subscriptions`, revalidate entitlements. Nothing else writes subscription state.

## D9. Email, storage, rate limits
Resend for email (React Email templates). Storage interface with R2 default and MinIO in dev. Upstash Ratelimit behind an interface, with an in-memory adapter for dev and tests only.

## D10. Subscriber compliance
Double opt-in with stored consent. One-click unsubscribe plus `List-Unsubscribe` headers. Honeypot on forms. Turnstile is not added unless real abuse appears.

## D11. Performance and accessibility budgets
Public pages are cached with `"use cache"` and tag invalidation on publish. CI gates: Lighthouse Performance >= 90 (target 95), Accessibility >= 95, SEO >= 95 on the default theme. axe in Playwright with zero serious or critical violations. Target WCAG 2.2 AA everywhere, including the dashboard.

## D12. Design system
`DESIGN.md` is produced in Phase 0 and reviewed once. After that, tokens are law. Raw hex and arbitrary Tailwind values outside the tokens file fail lint.

## D13. Analytics
First-party events table, written by a lightweight server endpoint with bot filtering and hashed visitor ids (no raw IP storage). Dashboards show only what was recorded.

## D14. AI
Vercel AI SDK, provider by env. Outputs land as drafts with a "generated" source marker. No code path publishes AI output without an explicit human action. Workspace-level setting controls whether AI features are on.

## D15. UI dependencies (Phase 0)
- `radix-ui` (unified package): behavior and accessibility for dialog, alert dialog, dropdown, select, tabs, tooltip, checkbox, switch, label, slot. It is what shadcn/ui builds on; we hand-style every primitive to our tokens instead of copying shadcn's default styles.
- `cmdk`: command menu filtering and keyboard model. Rendered inside our Radix dialog.
- `sonner`: toasts, used unstyled and themed with tokens.
- `clsx` + `tailwind-merge`: class composition so callers can override primitive classes predictably. `tailwind-merge` is extended with our custom type scale.
- `lucide-react`: icons (already in the stack).
- `@playwright/test` + `@axe-core/playwright`: screenshots and accessibility checks (already in the stack).
Not added: `class-variance-authority` (variant maps are plain objects), any theme provider library (a class on `<html>` is enough).

## D16. Token enforcement
The Tailwind theme resets colors, fonts, type scale, radii, shadows and animations to `initial`, then defines only Moult tokens, so off-token utilities do not compile. ESLint `no-restricted-syntax` rejects hex literals and arbitrary Tailwind values in `src/` outside `src/lib/tokens`. Arbitrary variants (`data-[state=open]:`, `[&_svg]:`) and CSS variable shorthands for Radix-provided sizes (`w-(--radix-select-trigger-width)`) stay allowed.
