import "server-only";
import { env } from "@/lib/env";

const appUrl = new URL(env.APP_URL);

/** The public address of a workspace's moult.site subdomain, e.g. https://acme.moult.site. */
export function siteUrl(slug: string, path = "") {
  return `${appUrl.protocol}//${slug}.${env.SITES_DOMAIN}${path}`;
}

export function siteHost(slug: string) {
  return `${slug}.${env.SITES_DOMAIN}`;
}

/**
 * The origin of a custom domain. Always https in production. In development, custom domains are
 * `*.localhost` names served by the dev server, so they use its protocol and port.
 */
export function customDomainOrigin(hostname: string) {
  if (env.NODE_ENV === "production") return `https://${hostname}`;
  return `${appUrl.protocol}//${hostname}${appUrl.port ? `:${appUrl.port}` : ""}`;
}

export type SiteLocation = {
  /** Scheme and host readers use, e.g. https://acme.com. */
  origin: string;
  /** Path the site lives under, "" or e.g. "/changelog". Every link and asset is built under it. */
  basePath: string;
  /** Host that serves the site directly without redirecting. Null for subdirectory hosting, where any of our hosts serves it under the base path. */
  host: string | null;
};

type TenantAddress = { slug: string; basePath: string | null; canonicalOrigin: string | null; customDomain: string | null };

/**
 * Where a site canonically lives (D35): under the customer's own path when subdirectory hosting is
 * set, else on its active custom domain, else on its moult.site subdomain.
 */
export function siteLocation(tenant: TenantAddress): SiteLocation {
  if (tenant.basePath && tenant.canonicalOrigin) return { origin: tenant.canonicalOrigin, basePath: tenant.basePath, host: null };
  if (tenant.customDomain) return { origin: customDomainOrigin(tenant.customDomain), basePath: "", host: tenant.customDomain };
  return { origin: siteUrl(tenant.slug), basePath: "", host: siteHost(tenant.slug) };
}

/** Absolute URL of a path on a site, e.g. absoluteUrl(location, "/dark-mode"). */
export function absoluteUrl(location: SiteLocation, path: string) {
  return `${location.origin}${sitePath(location.basePath, path)}`;
}

/** A site path under the base path: "/" and "/?q=1" become "/changelog" and "/changelog?q=1". */
export function sitePath(basePath: string, path: string) {
  if (!basePath) return path;
  return path === "/" || path.startsWith("/?") ? `${basePath}${path.slice(1)}` : `${basePath}${path}`;
}
