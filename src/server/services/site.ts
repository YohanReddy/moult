import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { parseMdx } from "@/lib/mdx";
import { selectPublishedUpdate, selectPublishedUpdates, selectSiteColorMode, selectTenant } from "@/server/db/queries/site";
import { siteTag, tenantTag } from "@/server/cache-tags";

/**
 * Public site data, cached with "use cache" and invalidated by tag whenever a workspace publishes,
 * unpublishes or changes its settings (D11). Nothing here ever returns drafts.
 */

export async function getTenant(tenantKey: string) {
  "use cache";
  cacheTag(tenantTag(tenantKey));
  cacheLife("hours");
  return selectTenant(tenantKey.toLowerCase());
}

function render(contentMdx: string) {
  // Content was validated on save. Validate again on render (CLAUDE.md, MDX safety) and fail closed.
  const parsed = parseMdx(contentMdx);
  return parsed.ok ? parsed.tree : null;
}

export async function getSiteFeed(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const rows = await selectPublishedUpdates(workspaceId);
  return rows.map((row) => ({ ...row, tree: render(row.contentMdx) }));
}

export async function getSiteUpdate(workspaceId: string, slug: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const row = await selectPublishedUpdate(workspaceId, slug);
  return row ? { ...row, tree: render(row.contentMdx) } : null;
}

export async function getSiteColorMode(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  return selectSiteColorMode(workspaceId);
}
