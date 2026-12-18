# Scope

Tags:
- **Built**: fully working and tested.
- **Foundation**: real and working, deliberately narrow.
- **Deferred**: not built. No route, no nav item, no UI, no marketing mention. Reason in `DEFERRED.md`.

## v1

| Area | Item | Tag | Notes |
|---|---|---|---|
| Foundation | Auth (email, OAuth), sessions | Built | Better Auth |
| Foundation | Workspaces, switching, settings, branding | Built | |
| Foundation | Members, invitations, roles (Owner, Admin, Editor, Viewer), ownership transfer | Built | Server-enforced |
| Foundation | Audit log for sensitive operations | Built | Append-only table, viewable by Owner and Admin |
| Publishing | Updates CRUD, slug, summary, cover, categories, tags, version, date, author, SEO | Built | |
| Publishing | Statuses: draft, in review, scheduled, published, archived | Built | Scheduling via Inngest |
| Publishing | Duplicate, unpublish, restore, bulk actions, search and filter | Built | |
| Publishing | Revision history, autosave | Built | Text diffs over MDX |
| Publishing | Editor: visual + source modes, slash menu, drag-drop images, video embeds, callouts, code blocks | Built | Tiptap + Monaco |
| Publishing | Preview before publish | Built | |
| Publishing | Collaborative (multi-cursor) editing | Deferred | Data model stays compatible |
| Structure | Products (multiple per workspace), categories (defaults + custom), collections (custom order) | Built | |
| Public site | Default theme, feed, update pages, search, filters, pagination, version nav, related updates | Built | |
| Public site | Theme customization: logo, colors, typography, light/dark, nav, header, footer, social, favicon, SEO | Built | |
| Public site | Custom CSS | Foundation | Sanitized, scoped |
| Public site | RSS, sitemap, Open Graph | Built | |
| Hosting | `slug.moult.site` subdomains | Built | |
| Hosting | Custom domains: verify, DNS instructions, SSL, status, canonical, redirects | Built | Vercel Domains API |
| Hosting | Subdirectory hosting (company.com/updates) | Foundation | Documented rewrite recipes |
| Hosting | Self-hosting | Deferred | Not promised anywhere |
| Developer | REST API v1, API keys, scopes, rate limits, typed contracts, docs | Built | |
| Developer | Webhooks: signed, retries, delivery logs, endpoint management | Built | |
| Developer | MDX/Markdown import and export (zip) | Built | Content portability |
| Developer | CLI: validate, preview, publish from CI | Foundation | Thin client over REST API |
| Developer | GitHub: connect repo, detect releases and merged PRs, draft generation with human approval, source tracking | Foundation | Never auto-publishes |
| Distribution | Subscribers: subscribe, double opt-in, unsubscribe, preferences, consent, delivery status | Built | |
| Distribution | Email publishing (on publish) | Built | Resend |
| Distribution | Product-specific subscriptions | Built | |
| Distribution | In-app "What's New" widget and embeddable components | Foundation | One embeddable script + React component |
| Distribution | Slack and other notification integrations | Deferred | Generic webhooks cover this for now |
| Analytics | Page views, uniques, views per update, referrers, search queries, subscriber growth, email delivery, opens and clicks, widget interactions | Built | Real events only |
| AI | Release notes from PR/technical text, tone rewrite, title and summary, category and tag suggestions, release digest, translate | Built | Always reviewable drafts |
| AI | Duplicate detection | Foundation | Embedding similarity on workspace's own updates |
| AI | Q&A over published history | Deferred | |
| Billing | Dodo Payments checkout, customer portal, webhooks, plan entitlements | Built | Free and Pro to start |
| Marketing | Home, pricing, features, docs | Built | Blog Deferred until there is content |
| Enterprise | SSO, advanced permissions, private changelogs | Deferred | |

## Plans (adjust in `plans.ts` only)

- **Free**: moult.site subdomain, 1 product, 3 members, 250 subscribers, Moult badge on public site.
- **Pro**: custom domain, unlimited products, 10 members, 5,000 subscribers, no badge, API, webhooks, GitHub, AI.

Final numbers and prices are a business decision. The code reads them from one typed file and Dodo product IDs from env.
