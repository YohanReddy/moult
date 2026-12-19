# Custom domain: manual test with a real domain

Automated tests stub DNS and the Vercel API (`src/server/domains.test.ts`). Run this checklist once
against production-like infrastructure before go-live, and again after any change to
`src/server/domains/` or `src/server/services/domains.ts`.

## Setup

- A deployment with `DOMAINS_DRIVER=vercel`, `VERCEL_API_TOKEN` (scoped to the team), `VERCEL_PROJECT_ID`
  of the project serving `moult.site`, and `VERCEL_TEAM_ID` if the project belongs to a team.
- Inngest connected (the polling and daily recheck jobs run there).
- A domain you control with access to its DNS, for example `updates.<your-domain>`.
- An owner account and a second account with the admin role in the same workspace.

## Checklist

1. **Validation.** On Domains, try `10.0.0.1`, `acme.moult.site`, `*.example.com` and `example`.
   Each is refused with a clear message. Paste `https://Updates.Example.com/path` and see it saved
   as `updates.example.com`.
2. **Ownership first.** Add the domain. Status is "Confirm ownership" with a TXT record at
   `_moult-verify.<host>`. In the Vercel dashboard, confirm the domain is **not** on the project yet.
3. **Wrong value.** Create the TXT record with a wrong value, press Check now: the page says a TXT
   record exists but doesn't match.
4. **Correct value.** Fix the record. Within a few minutes (or on Check now) the status becomes
   "Waiting for DNS" and the page lists the CNAME (or A for a root domain) that Vercel recommends.
   The domain now appears on the Vercel project.
5. **DNS.** Add the CNAME. Status becomes Active without pressing anything (polling job). Then:
   - `https://<host>/` serves the changelog with a valid certificate.
   - `https://<slug>.moult.site/some-update` 308-redirects to `https://<host>/some-update`.
   - Canonical tags, `sitemap.xml`, RSS links and OG image URLs use `https://<host>`.
   - The dashboard's site link points at the domain.
   - Audit log shows "added a custom domain" and "connected a custom domain".
6. **Misconfiguration.** Delete the CNAME. Run the `recheck-domains` function from the Inngest
   dashboard. Status becomes Misconfigured, the owner and the admin each get one email, the
   subdomain serves the site again without redirecting. Run it again: no second email.
7. **Recovery.** Restore the CNAME and rerun the recheck: Active again, redirects resume.
8. **Removal.** Remove the domain. The domain is gone from the Vercel project, the subdomain
   serves again, and the audit log shows the removal.
9. **Expiry.** Add a domain and never create the TXT record. After seven days (or by setting
   `expires_at` in the past and pressing Check now) it shows "Setup expired", and another
   workspace can now claim the hostname.
10. **Squatting.** From a second workspace, try to add a hostname that is active elsewhere: refused.
