import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { checkSitePage, notFoundHtml } from "@/server/services/site-routing";

/*
 * Host routing (D17). The app host serves the dashboard. Any other host is a public changelog:
 * `<slug>.<SITES_DOMAIN>` rewrites to /sites/<slug>, and a custom domain rewrites to
 * /sites/<hostname>. Slugs never contain dots and hostnames always do, so the two never collide.
 * Pages are checked for existence here first, so unknown sites and unpublished updates get a
 * real 404 status (D19). Found pages then render from the cached, tag-invalidated site data.
 */

const appHost = new URL(env.APP_URL).host.toLowerCase();
const sitesSuffix = `.${env.SITES_DOMAIN.toLowerCase()}`;

function tenantKeyFor(host: string): string | null {
  if (host.endsWith(sitesSuffix)) {
    const slug = host.slice(0, -sitesSuffix.length);
    return /^[a-z0-9-]+$/.test(slug) ? slug : null;
  }
  // A custom domain: drop any port, keep the hostname.
  const hostname = host.split(":")[0];
  return hostname.includes(".") ? hostname : null;
}

export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const { pathname } = request.nextUrl;

  if (host === appHost) {
    // Site routes are reachable only through a site host.
    if (pathname === "/sites" || pathname.startsWith("/sites/")) {
      return new NextResponse(null, { status: 404 });
    }
    return NextResponse.next();
  }

  const tenantKey = tenantKeyFor(host);
  if (!tenantKey) return new NextResponse(null, { status: 404 });

  const check = await checkSitePage(tenantKey, pathname);
  if (!check.found) {
    return new NextResponse(notFoundHtml(check.siteName), {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }

  const url = request.nextUrl.clone();
  url.pathname = `/sites/${tenantKey}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|__nextjs).*)"],
};
