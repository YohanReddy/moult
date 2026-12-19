import "server-only";
import { notFound } from "next/navigation";
import { getSiteTheme, getTenant } from "@/server/services/site";
import { absoluteUrl, sitePath } from "@/server/site-url";

/** Resolves the tenant and theme for a site request or 404s. Every read is cached and tag-invalidated. */
export async function loadSite(tenantKey: string) {
  const tenant = await getTenant(decodeURIComponent(tenantKey));
  if (!tenant) notFound();
  const site = await getSiteTheme(tenant.id);
  const { location } = tenant;
  return {
    tenant,
    ...site,
    /** Site-relative link, under the base path when there is one. */
    href: (path: string) => sitePath(location.basePath, path),
    absolute: (path: string) => absoluteUrl(location, path),
  };
}
