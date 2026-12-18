# Deferred

Anything listed here has no route, no nav item, no UI, and no marketing mention. Add an entry whenever scope is cut. Remove it only when the feature ships.

| Item | Why deferred | Prepared for it by |
|---|---|---|
| Collaborative (multi-cursor) editing | Large effort, not needed for launch | MDX text canonical format, revisions table |
| Self-hosting | No deployable artifact exists yet | Content/rendering separation, export |
| SSO (SAML, OIDC), SCIM | Enterprise phase | Better Auth supports it, roles already modeled |
| Advanced permissions | Enterprise phase | Role checks centralized in services |
| Private changelogs | Enterprise phase | Visibility fields on products |
| Slack and other notification integrations | Generic webhooks cover the need | Webhook event system |
| AI Q&A over published history | Needs retrieval over all updates, lower priority than writing workflow | Embeddings table from duplicate detection |
| Custom sender domains for email | Deliverability and DNS support burden | Sender abstraction in email service |
| SVG logo uploads | Needs a vetted sanitizer | Upload pipeline with MIME allowlist |
| Subscriber import | Consent cannot be proven | Consent records model |
| Locale routing and multi-language public sites | Translation produces text only in v1 | Update model has no locale assumptions to undo |
| Blog on the marketing site | No content yet | Marketing route group |
| Turnstile on forms | Honeypot and rate limits first, add if abuse appears | Ratelimit interface |
| More MDX components (Tabs, Video, Steps) and GFM tables | Each needs a renderer, a visual-editor node and round-trip fixtures; Callout proves the path | Allowlist and fixed component map in `src/lib/mdx` and `mdx-content.tsx` |
| Slug redirects after a published slug changes | Needs a redirects table and lookup in Proxy | Slug edit warns that shared links break |
| Generated Open Graph images | Needs the theme system to look right; text metadata (title, description, canonical) ships now | `generateMetadata` on feed and update pages |
| Shared rate limiter (Upstash) on auth routes | First shared-limiter endpoints arrive in Phase 3; Better Auth's per-instance limiter covers auth now (D18) | `src/server/ratelimit` named in CLAUDE.md |
| Themed 404 page for public sites | Proxy answers 404s with a self-contained page (D19); themes arrive in Phase 3 | `notFoundHtml` in `site-routing.ts` |
| Account settings (name, password change, delete account) | Not needed to reach a live changelog | Better Auth endpoints exist |
| Breadcrumbs in the app shell | The dashboard is two levels deep; a back link and the sidebar cover it. Revisit when nested routes appear | AppShell `nav` and `active` props |
| S3-compatible (R2) storage driver | No bucket or credentials exist yet; the local driver covers development and tests (D26) | Storage interface with presigned uploads, content-hashed keys |
| Versioned metadata (product, category, tags, version, release date) | Revisions hold title, summary and content only, so metadata edits on a live update apply at once, and with review on an editor can change them without approval (D24). Needs metadata in revisions and the public site reading it from there | Revisions table, `publish_changes` transition |
| Public collection pages | Out of scope for Phase 2 by the phase prompt; arrive with themes in Phase 3 (D31) | `collections` and `collection_updates` tables with order |
| File (non-image) uploads in the editor | Only raster images have a renderer and a validator | Upload pipeline with type allowlist |
| Favicons (app and per-workspace for public sites) | Per-workspace icons belong with themes in Phase 3; browsers log a 404 for `/favicon.ico` until then | Proxy matcher, site layout metadata |
