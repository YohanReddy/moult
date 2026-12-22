import "server-only";
import { env } from "@/lib/env";
import { accentPalette } from "@/lib/tokens/contrast";
import {
  publicCollectionExists,
  publishedUpdateExists,
  selectPausedDomain,
  selectProductBySlug,
  selectRedirectTarget,
  selectTenant,
  type Tenant,
} from "@/server/db/queries/site";
import { selectEmailSettings } from "@/server/db/queries/email-settings";
import { selectThemeRow } from "@/server/db/queries/theme";
import { siteLocation, sitePath, type SiteLocation } from "@/server/site-url";

/*
 * Request-time routing for public sites, called from proxy.ts (D19, D34, D35).
 *
 * With Cache Components a page's shell streams with a 200 before rendering reaches notFound(), and
 * Proxy cannot change the status of a rewrite, so 404s, canonical-host redirects and old-slug
 * redirects are all decided here first. `use cache` has no effect in Proxy, so host resolution
 * uses a small in-process cache with a 30 second lifetime. Proxy is bundled apart from Server
 * Actions and runs on many instances, so nothing can clear it from outside: a changed domain,
 * subdirectory or workspace address reaches every server within 30 seconds (D34). Page content
 * comes from the tag-cached site services and changes at once.
 */

const TENANT_TTL_MS = 30_000;
const MISSING_TTL_MS = 5_000;
const tenantCache = new Map<string, { tenant: Tenant | null; expires: number }>();

async function resolveTenant(tenantKey: string) {
  // Tests change domains and addresses between requests and need every lookup fresh.
  if (env.NODE_ENV === "test") return selectTenant(tenantKey);
  const hit = tenantCache.get(tenantKey);
  if (hit && hit.expires > Date.now()) return hit.tenant;
  const tenant = await selectTenant(tenantKey);
  if (tenantCache.size > 5000) tenantCache.clear();
  tenantCache.set(tenantKey, { tenant, expires: Date.now() + (tenant ? TENANT_TTL_MS : MISSING_TTL_MS) });
  return tenant;
}


/** Paths answered by route handlers, relative to the site root. They answer their own 404s. */
const FILE_ROUTES = new Set(["/rss.xml", "/sitemap.xml", "/robots.txt", "/search.json", "/og.png", "/site-icon.png"]);

/** Subscription pages and the endpoints their forms post to. The pages explain a bad link themselves. */
const SUBSCRIPTION_ROUTES = new Set(["/subscribe/confirm", "/subscribe/confirm/submit", "/subscribe/preferences", "/subscribe/preferences/submit"]);

/**
 * Answered on every address the site has ever been reachable at, without a redirect to the
 * canonical one. Browsers refuse redirects on the widget's cross-origin requests, and mail apps do
 * not follow them for one-click unsubscribe, so an install snippet or an old email would break the
 * day a custom domain is connected. Visits from a subdirectory site are reported straight to our
 * host, past the customer's proxy, which would make every reader look like one.
 */
const ANY_ADDRESS_ROUTES = new Set(["/widget.js", "/widget.json", "/subscribe/submit", "/unsubscribe", "/api/collect"]);

export type SiteRoute =
  | { kind: "rewrite"; path: string }
  | { kind: "redirect"; location: string; temporary?: boolean }
  | { kind: "not_found"; site: NotFoundSite | null; movedTo?: { name: string; url: string } };

export type NotFoundSite = { name: string; homeHref: string; accent: string | null; accentFg: string | null };

const withoutPort = (host: string) => host.split(":")[0];

function stripBasePath(pathname: string, basePath: string) {
  if (!basePath) return pathname;
  if (pathname === basePath) return "/";
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : null;
}

function locationUrl(location: SiteLocation, path: string, search: string) {
  return `${location.origin}${sitePath(location.basePath, path)}${search}`;
}

async function notFound(tenant: Tenant, location: SiteLocation): Promise<SiteRoute> {
  const theme = await selectThemeRow(tenant.id);
  const accent = theme?.accentColor && /^#[0-9a-f]{6}$/.test(theme.accentColor) ? theme.accentColor : null;
  const palette = accent ? accentPalette(accent, "light") : null;
  return {
    kind: "not_found",
    site: { name: tenant.name, homeHref: location.basePath || "/", accent: palette?.accentText ?? null, accentFg: palette?.accentFg ?? null },
  };
}

/**
 * An address nobody has, or a custom domain whose workspace is no longer on a plan with one. The
 * latter stops showing the changelog and says where it is. Links in emails already sent, and
 * widgets already installed, keep working.
 */
async function routePausedDomain({ tenantKey, pathname, search }: { tenantKey: string; pathname: string; search: string }): Promise<SiteRoute> {
  const tenant = tenantKey.includes(".") ? await selectPausedDomain(tenantKey.toLowerCase()) : null;
  if (!tenant) return { kind: "not_found", site: null };
  if (pathname === "/widget.js") return { kind: "rewrite", path: pathname };
  if (ANY_ADDRESS_ROUTES.has(pathname)) return { kind: "rewrite", path: `/sites/${tenant.slug}${pathname}` };
  const location = siteLocation(tenant);
  // Temporary: the domain comes back with the plan, and browsers keep permanent redirects.
  if (SUBSCRIPTION_ROUTES.has(pathname)) return { kind: "redirect", location: locationUrl(location, pathname, search), temporary: true };
  return { kind: "not_found", site: null, movedTo: { name: tenant.name, url: locationUrl(location, "/", "") } };
}

/**
 * Decides what a public request gets: the page (rewritten to /sites/<key>/...), a 308 to the
 * canonical address or to a renamed slug, or a 404.
 */
export async function routeSiteRequest(input: { tenantKey: string; host: string; pathname: string; search: string }): Promise<SiteRoute> {
  const tenant = await resolveTenant(input.tenantKey.toLowerCase());
  if (!tenant) return routePausedDomain(input);
  const location = siteLocation(tenant);

  const direct = stripBasePath(input.pathname, location.basePath) ?? input.pathname;
  // One script for every site, served as a static file. It reads its site from its own address.
  if (direct === "/widget.js") return { kind: "rewrite", path: direct };
  if (ANY_ADDRESS_ROUTES.has(direct)) return { kind: "rewrite", path: `/sites/${input.tenantKey}${direct}` };

  // Canonical address: a site with subdirectory hosting is served only under its base path; a site
  // with a custom domain only on that domain. Everything else moves there with a 308.
  const relative = stripBasePath(input.pathname, location.basePath);
  if (relative === null) return { kind: "redirect", location: locationUrl(location, input.pathname, input.search) };
  if (location.host && withoutPort(input.host) !== withoutPort(location.host)) return { kind: "redirect", location: locationUrl(location, relative, input.search) };

  const rewrite = (path: string): SiteRoute => ({ kind: "rewrite", path: `/sites/${input.tenantKey}${path === "/" ? "" : path}` });
  if (relative === "/favicon.ico") return rewrite("/site-icon.png");

  const params = new URLSearchParams(input.search);
  const product = params.get("product");
  if ((relative === "/" || relative === "/rss.xml") && product && !(await selectProductBySlug(tenant.id, product))) {
    const renamed = await selectRedirectTarget(tenant.id, "product", product);
    if (renamed) {
      params.set("product", renamed);
      return { kind: "redirect", location: locationUrl(location, relative, `?${params}`) };
    }
    // An unknown filter is not an error: the feed shows that nothing matches.
  }

  if (relative === "/" || FILE_ROUTES.has(relative) || SUBSCRIPTION_ROUTES.has(relative)) return rewrite(relative);
  if (relative === "/subscribe") return (await selectEmailSettings({ workspaceId: tenant.id })) ? rewrite(relative) : notFound(tenant, location);

  const segments = relative.split("/").filter(Boolean).map(decodeURIComponent);
  if (segments.length === 2 && segments[0] === "collections") {
    return (await publicCollectionExists(tenant.id, segments[1])) ? rewrite(relative) : notFound(tenant, location);
  }
  const isImage = segments.length === 2 && segments[1] === "og.png";
  if (segments.length === 1 || isImage) {
    if (await publishedUpdateExists(tenant.id, segments[0])) return rewrite(relative);
    const renamed = await selectRedirectTarget(tenant.id, "update", segments[0]);
    if (renamed) return { kind: "redirect", location: locationUrl(location, `/${encodeURIComponent(renamed)}${isImage ? "/og.png" : ""}`, input.search) };
  }
  return notFound(tenant, location);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * The 404 page sent from Proxy, in the site's accent. Self-contained (no app CSS is reachable from
 * here), so it uses system fonts and colors, which also follow the visitor's light or dark setting.
 */
export function notFoundHtml({ site, movedTo }: Extract<SiteRoute, { kind: "not_found" }>, nonce: string) {
  const title = site ? `Page not found · ${escapeHtml(site.name)} Changelog` : "Changelog not found";
  const body = site
    ? `<p class="code">404</p><h1>This page isn’t here</h1><p>The update may have been moved or unpublished, or the address has a typo.</p><p><a class="button" href="${escapeHtml(site.homeHref)}">See all ${escapeHtml(site.name)} updates</a></p>`
    : movedTo
      ? `<h1>This address is not connected right now</h1><p>The ${escapeHtml(movedTo.name)} changelog is at its Moult address.</p><p><a class="button" href="${escapeHtml(movedTo.url)}">Go to the changelog</a></p>`
      : `<h1>No changelog lives here</h1><p>Check the address and try again.</p>`;
  const accent = site?.accent ? `--accent:${site.accent};--accent-fg:${site.accentFg};` : "--accent:LinkText;--accent-fg:Canvas;";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style nonce="${nonce}">:root{color-scheme:light dark;${accent}}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:.75rem 0;opacity:.85}.code{font-size:.875rem;opacity:.6}.button{display:inline-block;margin-top:.5rem;padding:.5rem .875rem;border-radius:6px;background:var(--accent);color:var(--accent-fg);text-decoration:none;font-weight:500}@media (prefers-color-scheme:dark){.button{background:LinkText;color:Canvas}}</style></head><body><main>${body}</main></body></html>`;
}
