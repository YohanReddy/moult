import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedEntry } from "@/components/site/update-views";
import { getSiteCollection } from "@/server/services/site";
import { loadSite } from "../../data";
import { JsonLd } from "../../json-ld";

async function load(params: PageProps<"/sites/[tenantKey]/collections/[slug]">["params"]) {
  const { tenantKey, slug } = await params;
  const site = await loadSite(tenantKey);
  const collection = await getSiteCollection(site.tenant.id, decodeURIComponent(slug));
  if (!collection) notFound();
  return { site, collection };
}

/** Site pages block on cached reads rather than streaming a skeleton (see the layout). */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/sites/[tenantKey]/collections/[slug]">): Promise<Metadata> {
  const { site, collection } = await load(params);
  const url = site.absolute(`/collections/${collection.slug}`);
  return {
    title: collection.name,
    description: collection.description || undefined,
    alternates: { canonical: url },
    openGraph: { title: collection.name, description: collection.description || undefined, url },
  };
}

/** A collection's public updates in the order its editors chose. */
export default async function CollectionPage({ params }: PageProps<"/sites/[tenantKey]/collections/[slug]">) {
  const { site, collection } = await load(params);
  return (
    <div className="mx-auto max-w-site px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: collection.name,
          description: collection.description || undefined,
          url: site.absolute(`/collections/${collection.slug}`),
          hasPart: collection.items.map((item) => ({ "@type": "BlogPosting", headline: item.title, url: site.absolute(`/${item.slug}`) })),
        }}
      />
      <div className="flex max-w-2xl flex-col gap-3 pb-10">
        <p className="text-sm text-fg-subtle">Collection</p>
        <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{collection.name}</h1>
        {collection.description ? <p className="text-lg text-fg-muted text-pretty">{collection.description}</p> : null}
      </div>
      <ol className="flex flex-col">
        {collection.items.map((update) => (
          <FeedEntry key={update.slug} update={update} href={site.href(`/${update.slug}`)} />
        ))}
      </ol>
    </div>
  );
}
