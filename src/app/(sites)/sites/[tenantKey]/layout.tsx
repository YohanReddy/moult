import type { Metadata } from "next";
import { SiteShell } from "@/components/site/site-shell";
import { tenantBaseUrl } from "@/server/site-url";
import { loadSite } from "./data";

/*
 * The site shell depends on the tenant (name, color mode), so the layout reads params and the
 * cached tenant before rendering instead of streaming behind a skeleton. Those reads are cache hits,
 * so blocking costs little and avoids a layout shift on every public page. Status codes for unknown
 * pages are decided earlier, in proxy.ts (D19).
 */
export const instant = false;

export async function generateMetadata({ params }: LayoutProps<"/sites/[tenantKey]">): Promise<Metadata> {
  const { tenantKey } = await params;
  const { tenant } = await loadSite(tenantKey);
  const base = tenantBaseUrl(decodeURIComponent(tenantKey));
  return {
    metadataBase: new URL(base),
    title: { absolute: `${tenant.name} Changelog`, template: `%s · ${tenant.name} Changelog` },
    description: `New features, improvements and fixes from ${tenant.name}.`,
    alternates: { types: { "application/rss+xml": [{ url: "/rss.xml", title: `${tenant.name} Changelog` }] } },
    openGraph: { siteName: `${tenant.name} Changelog`, type: "website" },
    robots: { index: true, follow: true },
  };
}

const schemeClass = { light: "", dark: "dark", system: "scheme-system" } as const;

export default async function SiteLayout({ children, params }: LayoutProps<"/sites/[tenantKey]">) {
  const { tenantKey } = await params;
  const { tenant, colorMode } = await loadSite(tenantKey);
  return (
    <div className={schemeClass[colorMode]}>
      <SiteShell name={tenant.name} homeHref="/">
        {children}
      </SiteShell>
    </div>
  );
}
