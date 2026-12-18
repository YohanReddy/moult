import "server-only";
import { env } from "@/lib/env";

const protocol = () => new URL(env.APP_URL).protocol;

/** The public address of a workspace's changelog, e.g. https://acme.moult.site. */
export function siteUrl(slug: string, path = "") {
  return `${protocol()}//${slug}.${env.SITES_DOMAIN}${path}`;
}

export function siteHost(slug: string) {
  return `${slug}.${env.SITES_DOMAIN}`;
}

/** Base URL for a tenant key from the proxy: a workspace slug or a custom hostname. */
export function tenantBaseUrl(tenantKey: string) {
  return tenantKey.includes(".") ? `https://${tenantKey}` : siteUrl(tenantKey);
}
