import "server-only";
import { notFound } from "next/navigation";
import { getSiteColorMode, getSiteFeed, getTenant } from "@/server/services/site";

/** Resolves the tenant for a site request or 404s. Every read below is cached and tag-invalidated. */
export async function loadSite(tenantKey: string) {
  const tenant = await getTenant(decodeURIComponent(tenantKey));
  if (!tenant) notFound();
  const [colorMode, feed] = await Promise.all([getSiteColorMode(tenant.id), getSiteFeed(tenant.id)]);
  return { tenant, colorMode, feed };
}
