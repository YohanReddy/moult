import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";
import { parseMdx, plainText } from "@moult/mdx";
import { prefixTsQuery, searchTerms, snippet } from "@/lib/site-search";
import { widgetColors } from "@/lib/tokens/widget";
import { themeStylesheet } from "@/lib/theme/style";
import { selectThemeRow } from "@/server/db/queries/theme";
import {
  searchPublished,
  selectAllPublished,
  selectCategoryBySlug,
  selectFeedPage,
  selectNeighbors,
  selectProductBySlug,
  selectProductVersions,
  selectPublicCollection,
  selectPublicCollectionSlugs,
  selectPublishedUpdate,
  selectRelated,
  selectSiteFilters,
  selectTenant,
  type FeedCursor,
} from "@/server/db/queries/site";
import { getEntitlements } from "@/server/billing/entitlements";
import { siteTag, tenantTag } from "@/server/cache-tags";
import { absoluteUrl, siteLocation } from "@/server/site-url";
import { loadSubscribeInfo } from "./subscriptions";
import { badgeHref, resolveThemeImages, themeFromRow } from "./theme";

/**
 * Public site data, cached with "use cache" and invalidated by tag whenever a workspace publishes,
 * unpublishes, or changes its settings, theme or domains (D11). Nothing here ever returns drafts.
 */

export async function getTenant(tenantKey: string) {
  "use cache";
  cacheTag(tenantTag(tenantKey));
  const tenant = await selectTenant(tenantKey.toLowerCase());
  if (!tenant) {
    // Short: a paused domain comes back when its workspace upgrades, which only clears siteTag.
    cacheLife("minutes");
    return null;
  }
  cacheLife("hours");
  cacheTag(siteTag(tenant.id));
  return { ...tenant, location: siteLocation(tenant) };
}

export type SiteTenant = NonNullable<Awaited<ReturnType<typeof getTenant>>>;

function render(contentMdx: string) {
  // Content was validated on save. Validate again on render (CLAUDE.md, MDX safety) and fail closed.
  const parsed = parseMdx(contentMdx);
  return parsed.ok ? parsed.tree : null;
}

export async function getSiteTheme(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const [row, { features }] = await Promise.all([selectThemeRow(workspaceId), getEntitlements(workspaceId)]);
  const theme = themeFromRow(row);
  return { theme, badgeHref: badgeHref(theme, features.hideBadge), images: await resolveThemeImages(workspaceId, theme), stylesheet: themeStylesheet(theme) };
}

export async function getSiteFilters(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  return selectSiteFilters(workspaceId);
}

const WIDGET_ITEMS = 10;

/** Everything the in-app widget shows: the latest updates, how to subscribe, and the site's colors. */
export async function getWidgetData(tenant: SiteTenant, productSlug?: string) {
  "use cache";
  cacheTag(siteTag(tenant.id));
  cacheLife("hours");
  const product = productSlug ? await selectProductBySlug(tenant.id, productSlug) : null;
  const [page, theme, info, { features }] = await Promise.all([
    productSlug && !product ? { items: [] } : selectFeedPage(tenant.id, { productId: product?.id, limit: WIDGET_ITEMS }),
    selectThemeRow(tenant.id),
    loadSubscribeInfo(tenant.id),
    getEntitlements(tenant.id),
  ]);
  const { accentColor, colorMode, showBadge } = themeFromRow(theme);
  const url = (path: string) => absoluteUrl(tenant.location, path);
  return {
    site: { name: tenant.name, url: url("/"), badgeUrl: badgeHref({ showBadge }, features.hideBadge) },
    theme: { mode: colorMode, light: widgetColors(accentColor, "light"), dark: widgetColors(accentColor, "dark") },
    updates: page.items.map((update) => ({
      id: update.id,
      title: update.title,
      summary: update.summary,
      url: url(`/${update.slug}`),
      date: update.publishedAt.toISOString(),
      publishedAt: (update.wentLiveAt ?? update.publishedAt).toISOString(),
      product: update.productName,
      category: update.categoryName,
      version: update.version,
    })),
    subscribe: info ? { statement: info.statement.text, privacyPolicyUrl: info.privacyPolicyUrl, products: info.products.map(({ id, name }) => ({ id, name })) } : null,
  };
}

/** What the subscribe form shows, or null while the workspace has no sender details. */
export async function getSubscribeInfo(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  return loadSubscribeInfo(workspaceId);
}

export const FEED_PAGE_SIZE = 20;

const cursorSchema = z.object({ date: z.iso.datetime({ offset: true }), live: z.iso.datetime({ offset: true }), id: z.uuid() });

export function encodeCursor(cursor: FeedCursor) {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(value: string | undefined): FeedCursor | undefined {
  if (!value || value.length > 300) return undefined;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export type FeedQuery = { product?: string; category?: string; cursor?: string };

/** One page of the feed. Unknown filters resolve to nothing rather than to everything. */
export async function getFeedPage(workspaceId: string, query: FeedQuery) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const [product, category] = await Promise.all([
    query.product ? selectProductBySlug(workspaceId, query.product) : null,
    query.category ? selectCategoryBySlug(workspaceId, query.category) : null,
  ]);
  if ((query.product && !product) || (query.category && !category)) return { items: [], nextCursor: null, product, category, versions: [] };
  const [page, versions] = await Promise.all([
    selectFeedPage(workspaceId, { productId: product?.id, categoryId: category?.id, cursor: decodeCursor(query.cursor), limit: FEED_PAGE_SIZE }),
    product ? selectProductVersions(workspaceId, product.id) : [],
  ]);
  return {
    items: page.items.map((row) => ({ ...row, tree: render(row.contentMdx) })),
    nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
    product,
    category,
    versions,
  };
}

export async function getSiteUpdate(workspaceId: string, slug: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const row = await selectPublishedUpdate(workspaceId, slug);
  if (!row) return null;
  const [neighbors, versionNeighbors, related] = await Promise.all([
    selectNeighbors(workspaceId, row, { sameProduct: false }),
    row.version ? selectNeighbors(workspaceId, row, { sameProduct: true, versionedOnly: true }) : null,
    selectRelated(workspaceId, { id: row.id, productId: row.productId, categoryId: row.categoryId, tagIds: row.tags.map((tag) => tag.id) }),
  ]);
  return { ...row, tree: render(row.contentMdx), neighbors, versionNeighbors, related };
}

export async function getSiteCollection(workspaceId: string, slug: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const collection = await selectPublicCollection(workspaceId, slug);
  return collection ? { ...collection, items: collection.items.map((row) => ({ ...row, tree: render(row.contentMdx) })) } : null;
}

/** Published updates for RSS, newest first, optionally for one product. Null for an unknown product. */
export async function getFeedEntries(workspaceId: string, productSlug: string | null, limit = 50) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const product = productSlug ? await selectProductBySlug(workspaceId, productSlug) : null;
  if (productSlug && !product) return null;
  const rows = await selectAllPublished(workspaceId, { productId: product?.id, limit });
  return { product, items: rows.map((row) => ({ ...row, tree: render(row.contentMdx) })) };
}

export async function getSitemapEntries(workspaceId: string) {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("hours");
  const [updates, collections] = await Promise.all([selectAllPublished(workspaceId, { limit: 5000 }), selectPublicCollectionSlugs(workspaceId)]);
  return { updates: updates.map(({ slug, updatedAt }) => ({ slug, updatedAt })), collections };
}

export type SearchResult = { slug: string; title: string; snippet: string; productName: string; publishedAt: string };

/** As-you-type search over published updates. Returns at most eight results. */
export async function searchSite(workspaceId: string, query: string): Promise<{ terms: string[]; results: SearchResult[] }> {
  "use cache";
  cacheTag(siteTag(workspaceId));
  cacheLife("minutes");
  const tsquery = prefixTsQuery(query);
  const terms = searchTerms(query);
  if (!tsquery) return { terms, results: [] };
  const rows = await searchPublished(workspaceId, tsquery, 8);
  return {
    terms,
    results: rows.map((row) => {
      const tree = render(row.contentMdx);
      const body = [row.summary, tree ? plainText(tree) : ""].filter(Boolean).join(" ");
      return { slug: row.slug, title: row.title, snippet: snippet(body, terms), productName: row.productName, publishedAt: row.publishedAt.toISOString() };
    }),
  };
}
