import "server-only";
import { publishedUpdateExists, selectTenant } from "@/server/db/queries/site";

/**
 * Request-time existence check for public pages, called from proxy.ts.
 *
 * With Cache Components the page shell streams with a 200 before rendering reaches notFound(),
 * and Proxy cannot change the status of a rewrite, so a real 404 for an unknown site or an
 * unpublished update is answered directly from Proxy (node_modules/next/dist/docs/app/guides/
 * streaming.md, "Status codes"). `use cache` has no effect in Proxy, so these are small indexed
 * reads, not cached ones (D19).
 */

/** Paths served by route handlers, which answer their own 404s. */
const FILE_ROUTES = new Set(["/rss.xml", "/sitemap.xml", "/robots.txt"]);

export type SitePageCheck = { found: true } | { found: false; siteName: string | null };

export async function checkSitePage(tenantKey: string, pathname: string): Promise<SitePageCheck> {
  if (FILE_ROUTES.has(pathname)) return { found: true };
  const tenant = await selectTenant(tenantKey.toLowerCase());
  if (!tenant) return { found: false, siteName: null };

  const segments = pathname.split("/").filter(Boolean);
  // The site has two page routes: the feed and one update. Anything deeper has no route.
  if (segments.length === 0) return { found: true };
  if (segments.length === 1 && (await publishedUpdateExists(tenant.id, decodeURIComponent(segments[0])))) {
    return { found: true };
  }
  return { found: false, siteName: tenant.name };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * The 404 page sent from Proxy. Self-contained (no app CSS is reachable from here), so it uses
 * system colors and fonts, which also follow the visitor's light or dark preference.
 */
export function notFoundHtml(siteName: string | null) {
  const title = siteName ? `Page not found · ${escapeHtml(siteName)} Changelog` : "Changelog not found";
  const body = siteName
    ? `<h1>This page isn’t here</h1><p>The update may have been moved or unpublished.</p><p><a href="/">See all ${escapeHtml(siteName)} updates</a></p>`
    : `<h1>No changelog lives here</h1><p>Check the address and try again.</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:.5rem 0;opacity:.8}a{color:LinkText}</style></head><body><main>${body}</main></body></html>`;
}
