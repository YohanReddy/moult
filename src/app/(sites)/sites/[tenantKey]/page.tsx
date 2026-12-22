import type { Metadata } from "next";
import { ArrowRight, Rss } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CategoryLabel } from "@/components/updates/category-badge";
import { SubscribeForm } from "@/components/site/subscribe-form";
import { FeedEntry } from "@/components/site/update-views";
import { cn } from "@/lib/cn";
import { getFeedPage, getSiteFilters, getSubscribeInfo } from "@/server/services/site";
import { loadSite } from "./data";
import { JsonLd } from "./json-ld";

/** Site pages block on cached reads rather than streaming a skeleton (see the layout). */
export const instant = false;

type Search = { product?: string; category?: string; cursor?: string };

function readSearch(raw: Record<string, string | string[] | undefined>): Search {
  const one = (value: string | string[] | undefined) => (typeof value === "string" && value.length <= 300 ? value : undefined);
  return { product: one(raw.product), category: one(raw.category), cursor: one(raw.cursor) };
}

function query(search: Search) {
  const params = new URLSearchParams(Object.entries(search).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const value = params.toString();
  return value ? `?${value}` : "";
}

export async function generateMetadata({ params, searchParams }: PageProps<"/sites/[tenantKey]">): Promise<Metadata> {
  const { tenantKey } = await params;
  const search = readSearch(await searchParams);
  const { tenant, absolute } = await loadSite(tenantKey);
  const filtered = Boolean(search.product || search.category || search.cursor);
  const productFeed = search.product ? `/rss.xml?product=${encodeURIComponent(search.product)}` : null;
  return {
    alternates: {
      // Filtered and later pages point search engines at the main feed.
      canonical: absolute("/"),
      types: productFeed ? { "application/rss+xml": [{ url: absolute(productFeed), title: `${tenant.name} Changelog: ${search.product}` }] } : undefined,
    },
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function SiteFeed({ params, searchParams }: PageProps<"/sites/[tenantKey]">) {
  const { tenantKey } = await params;
  const search = readSearch(await searchParams);
  const { tenant, theme, href, absolute } = await loadSite(tenantKey);
  const [page, filters, subscribe] = await Promise.all([getFeedPage(tenant.id, search), getSiteFilters(tenant.id), getSubscribeInfo(tenant.id)]);
  const filtered = Boolean(search.product || search.category);
  const filterHref = (next: Search) => href(`/${query({ product: next.product, category: next.category })}`);
  const nextPath = page.nextCursor ? `/${query({ ...search, cursor: page.nextCursor })}` : null;
  const nextHref = nextPath ? href(nextPath) : null;
  const rssHref = href(search.product ? `/rss.xml?product=${encodeURIComponent(search.product)}` : "/rss.xml");

  return (
    <div className="mx-auto max-w-site px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
      {nextPath ? <link rel="next" href={absolute(nextPath)} /> : null}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Blog",
          name: `${tenant.name} Changelog`,
          url: absolute("/"),
          publisher: { "@type": "Organization", name: tenant.name },
        }}
      />
      <div className="flex max-w-2xl flex-col gap-3 pb-8">
        <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{theme.headline ?? `What’s new in ${tenant.name}`}</h1>
        <p className="text-lg text-fg-muted text-pretty">{theme.tagline ?? "New features, improvements and fixes, as they ship."}</p>
        {subscribe && !search.cursor ? (
          <div className="py-2">
            <SubscribeForm action={href("/subscribe/submit")} products={subscribe.products} statement={subscribe.statement.text} privacyPolicyUrl={subscribe.privacyPolicyUrl} />
          </div>
        ) : null}
        <a href={rssHref} className="inline-flex w-fit items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
          <Rss className="size-4" aria-hidden /> {page.product ? `RSS feed for ${page.product.name}` : "RSS feed"}
        </a>
      </div>

      {filters.products.length > 1 || filters.categories.length > 1 ? (
        <div className="flex flex-col gap-3 pb-8">
          {filters.products.length > 1 ? (
            <nav aria-label="Products" className="flex flex-wrap gap-2">
              <FilterChip href={filterHref({ category: search.category })} active={!search.product}>
                All products
              </FilterChip>
              {filters.products.map((product) => (
                <FilterChip key={product.id} href={filterHref({ product: product.slug, category: search.category })} active={search.product === product.slug}>
                  {product.name}
                </FilterChip>
              ))}
            </nav>
          ) : null}
          {filters.categories.length > 1 ? (
            <nav aria-label="Categories" className="flex flex-wrap gap-2">
              <FilterChip href={filterHref({ product: search.product })} active={!search.category}>
                All categories
              </FilterChip>
              {filters.categories.map((category) => (
                <FilterChip key={category.id} href={filterHref({ product: search.product, category: category.slug })} active={search.category === category.slug}>
                  <CategoryLabel name={category.name} color={category.color} />
                </FilterChip>
              ))}
            </nav>
          ) : null}
        </div>
      ) : null}

      {page.versions.length ? (
        <details className="mb-8 w-fit rounded-lg border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
            {page.product?.name} versions <span className="font-normal text-fg-subtle">({page.versions.length})</span>
          </summary>
          <ul className="flex max-h-72 flex-col overflow-y-auto border-t py-1">
            {page.versions.map((version) => (
              <li key={version.slug}>
                <Link href={href(`/${version.slug}`)} className="block px-3 py-1.5 font-mono text-sm hover:bg-subtle">
                  {version.version}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {page.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-t py-16 text-center">
          <p className="text-fg-muted">{filtered ? "No updates match these filters." : search.cursor ? "There are no more updates." : "Nothing published yet. Check back soon."}</p>
          {filtered || search.cursor ? (
            <Link href={href("/")} className="text-sm font-medium text-accent-text hover:underline">
              See all updates
            </Link>
          ) : null}
        </div>
      ) : (
        <ol className="flex flex-col">
          {page.items.map((update) => (
            <FeedEntry key={update.slug} update={update} href={href(`/${update.slug}`)} />
          ))}
        </ol>
      )}

      {nextHref ? (
        <nav aria-label="Pagination" className="flex justify-center border-t pt-10">
          <Link href={nextHref} rel="next" className="inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium hover:border-border-strong">
            Older updates <ArrowRight className="size-4" aria-hidden />
          </Link>
        </nav>
      ) : null}
    </div>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      scroll={false}
      className={cn(
        "inline-flex h-8 items-center rounded-full border px-3 text-sm",
        active ? "border-fg bg-fg text-surface" : "text-fg-muted hover:border-border-strong hover:text-fg",
      )}
    >
      {children}
    </Link>
  );
}
