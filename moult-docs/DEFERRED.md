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
