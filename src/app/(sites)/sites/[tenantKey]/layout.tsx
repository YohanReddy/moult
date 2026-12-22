import type { Metadata } from "next";
import { headers } from "next/headers";
import { SiteFrame } from "@/components/site/site-frame";
import { VisitBeacon } from "@/components/site/visit-beacon";
import { SiteSearch } from "@/components/site/site-search";
import { siteUrl } from "@/server/site-url";
import { loadSite } from "./data";

/*
 * The site frame depends on the tenant and its theme, so the layout reads them before rendering
 * instead of streaming behind a skeleton. Those reads are cache hits, so blocking costs little and
 * avoids a layout shift on every public page. Status codes and canonical redirects are decided
 * earlier, in proxy.ts (D19, D35).
 */
export const instant = false;

export async function generateMetadata({ params }: LayoutProps<"/sites/[tenantKey]">): Promise<Metadata> {
  const { tenantKey } = await params;
  const { tenant, theme, images, absolute } = await loadSite(tenantKey);
  const siteName = `${tenant.name} Changelog`;
  const description = theme.seoDescription ?? `New features, improvements and fixes from ${tenant.name}.`;
  return {
    metadataBase: new URL(tenant.location.origin),
    title: { absolute: theme.headline ?? siteName, template: theme.seoTitleTemplate ?? `%s · ${siteName}` },
    description,
    alternates: { canonical: absolute("/"), types: { "application/rss+xml": [{ url: absolute("/rss.xml"), title: siteName }] } },
    openGraph: { siteName, type: "website", url: absolute("/"), images: [{ url: absolute("/og.png"), width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image" },
    icons: { icon: [{ url: absolute("/site-icon.png"), type: images.favicon?.mimeType ?? "image/png" }] },
    robots: { index: true, follow: true },
  };
}

export default async function SiteLayout({ children, params }: LayoutProps<"/sites/[tenantKey]">) {
  const { tenantKey } = await params;
  const [{ tenant, theme, images, stylesheet, badgeHref, href }, requestHeaders] = await Promise.all([loadSite(tenantKey), headers()]);
  // Under subdirectory hosting the page's own address is the customer's proxy, so visits are
  // reported to ours directly (see ANY_ADDRESS_ROUTES).
  const collect = tenant.location.basePath ? siteUrl(tenant.slug, "/api/collect") : "/api/collect";
  return (
    <SiteFrame
      nonce={requestHeaders.get("x-nonce") ?? undefined}
      name={tenant.name}
      homeHref={href("/")}
      theme={theme}
      images={images}
      stylesheet={stylesheet}
      search={<SiteSearch basePath={tenant.location.basePath} collect={collect} />}
      badgeHref={badgeHref}
    >
      {children}
      <VisitBeacon endpoint={collect} basePath={tenant.location.basePath} />
    </SiteFrame>
  );
}
