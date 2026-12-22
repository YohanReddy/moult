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
| More MDX components (Tabs, Video, Steps) and GFM tables | Each needs a renderer, a visual-editor node and round-trip fixtures; Callout proves the path | Allowlist and fixed component map in `packages/mdx` and `mdx-content.tsx` |
| Shared rate limiter on auth routes and public search | The limiter and its Upstash driver exist and guard the API and webhooks (D42). Better Auth still counts per instance (D18), and public search is unlimited. No Upstash database exists yet | `src/server/ratelimit` policies |
| Account settings (name, password change, delete account) | Not needed to reach a live changelog | Better Auth endpoints exist |
| Breadcrumbs in the app shell | The dashboard is two levels deep; a back link and the sidebar cover it. Revisit when nested routes appear | AppShell `nav` and `active` props |
| S3-compatible (R2) storage driver | **Blocks launch.** No bucket or credentials exist yet; the local driver covers development and tests only (D26) | Storage interface with presigned uploads, content-hashed keys |
| Versioned metadata (product, category, tags, version, release date) | Revisions hold title, summary and content only, so metadata edits on a live update apply at once, and with review on an editor can change them without approval (D24). Needs metadata in revisions and the public site reading it from there | Revisions table, `publish_changes` transition |
| File (non-image) uploads in the editor | Only raster images have a renderer and a validator | Upload pipeline with type allowlist |
| Dashboard favicon | Public sites have per-workspace icons; the app needs a brand mark first | Metadata in the app layout |
| More than one custom domain per workspace, and apex plus www pairs | One canonical domain covers launch. Pro includes one (`plans.ts`) | `domains` table with a global unique host |
| Tag-invalidated host cache in Proxy | Proxy cannot see Server Action tag invalidation; a 30-second TTL covers it (D34) | Host lookup in `site-routing.ts` behind one function |
| Publishing `@moult/cli` to npm | Needs an npm organization and the owner's approval. Do it before go-live, because the docs use `npx @moult/cli` | `pnpm cli:build` produces the package's single file |
| Registering the production GitHub App | Needs a GitHub account that owns it. Until its settings exist, the GitHub tab says it is not set up | Settings listed at `/docs/github` |
| Local images in the CLI, and image upload through the API | Zip import covers moving images; the API has no upload endpoint yet | `storeImage` in the uploads service |
| Cover image on updates | Listed as built in SCOPE, but no phase prompt before Phase 5 asked for the field and it does not exist. Emails show the images in the content instead | Upload pipeline; one column and one place each in the editor, site, email and API |
| Choosing per update whether to email, through the API and CLI | The workspace setting and the 7-day release date rule cover pipelines (D49) | `updates.email_subscribers` |
| Error monitoring | **Blocks launch.** Needs the owner to choose a service and open an account | Errors are logged without request content |
| Editing a selection with AI in MDX mode | The visual editor knows where a paragraph starts and ends; source text needs its own selection logic | `selection` feature works on any MDX passage |
| Yearly billing, coupons and seats beyond the plan | One monthly price is enough to learn from | `plans.ts`, Dodo products |
| Usage limits on AI by plan, and a usage page | 60 suggestions an hour is a cost ceiling; real use should set the numbers | `ai_generations` holds tokens per request |
| Index for similar-update search | A workspace has hundreds of updates, and reading them all takes milliseconds (D61) | `update_embeddings` table |
| Analytics export and API | Nobody has asked; the dashboard covers launch | `analytics_daily` table |
