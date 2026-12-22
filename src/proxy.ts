import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { newNonce, siteCsp } from "@/server/csp";
import { notFoundHtml, routeSiteRequest } from "@/server/services/site-routing";

/*
 * Host routing (D17). The app host serves the dashboard. Any other host is a public changelog:
 * `<slug>.<SITES_DOMAIN>` is a workspace subdomain, anything else a custom domain. Reserved
 * subdomains (www, app, api, ...) are workspace slugs nobody can take, so they 404 cleanly.
 * routeSiteRequest decides between the page, a 308 to the canonical address or a renamed slug,
 * and a real 404 (D19, D34, D35).
 */

const appHost = new URL(env.APP_URL).host.toLowerCase();
const sitesSuffix = `.${env.SITES_DOMAIN.toLowerCase()}`;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

function tenantKeyFor(host: string): string | null {
  const hostname = host.split(":")[0];
  if (host.endsWith(sitesSuffix)) {
    const label = host.slice(0, -sitesSuffix.length);
    if (SLUG.test(label)) return label;
    // A dotted name under the sites domain is only meaningful in development, where custom
    // domains are *.localhost names (src/server/domains/hostname.ts).
    return env.NODE_ENV !== "production" && HOSTNAME.test(hostname) ? hostname : null;
  }
  return HOSTNAME.test(hostname) ? hostname : null;
}

export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const { pathname, search } = request.nextUrl;

  if (host === appHost) {
    // Site routes are reachable only through a site host.
    if (pathname === "/sites" || pathname.startsWith("/sites/")) return new NextResponse(null, { status: 404 });
    // The appearance preview renders customer CSS on the app host, under the site's policy.
    if (pathname.startsWith("/preview/")) return withCsp(request, (headers) => NextResponse.next({ request: { headers } }), { framedByApp: true });
    return NextResponse.next();
  }

  const tenantKey = tenantKeyFor(host);
  const route = tenantKey ? await routeSiteRequest({ tenantKey, host, pathname, search }) : ({ kind: "not_found", site: null } as const);

  if (route.kind === "redirect") return NextResponse.redirect(route.location, route.temporary ? 307 : 308);
  if (route.kind === "not_found") {
    const nonce = newNonce();
    return new NextResponse(notFoundHtml(route, nonce), {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": siteCsp(nonce) },
    });
  }
  const url = request.nextUrl.clone();
  url.pathname = route.path;
  return withCsp(request, (headers) => NextResponse.rewrite(url, { request: { headers } }), { host });
}

/** Passes a fresh nonce to rendering through the request's CSP header (how Next.js finds it) and x-nonce. */
function withCsp(request: NextRequest, respond: (headers: Headers) => NextResponse, opts: { framedByApp?: boolean; host?: string } = {}) {
  const nonce = newNonce();
  const policy = siteCsp(nonce, opts);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const response = respond(headers);
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = {
  // Static assets are served without a host check, under both /_next and the /_moult asset
  // prefix used for subdirectory hosting (D35).
  matcher: ["/((?!_next/static|_next/image|_moult/_next/|__nextjs).*)"],
};
