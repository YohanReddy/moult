import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SubscribeForm } from "@/components/site/subscribe-form";
import { UpdateArticle } from "@/components/site/update-views";
import { plainText } from "@moult/mdx";
import { getSiteUpdate, getSubscribeInfo } from "@/server/services/site";
import { loadSite } from "../data";
import { JsonLd } from "../json-ld";

async function load(params: PageProps<"/sites/[tenantKey]/[slug]">["params"]) {
  const { tenantKey, slug } = await params;
  const site = await loadSite(tenantKey);
  const update = await getSiteUpdate(site.tenant.id, decodeURIComponent(slug));
  if (!update) notFound();
  return { site, update };
}

function describe(update: NonNullable<Awaited<ReturnType<typeof getSiteUpdate>>>) {
  if (update.summary) return update.summary;
  const text = update.tree ? plainText(update.tree).replace(/\s+/g, " ").trim() : "";
  return text.length > 160 ? `${text.slice(0, 157).replace(/\s+\S*$/, "")}…` : text || undefined;
}

/** Site pages block on cached reads rather than streaming a skeleton (see the layout). */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/sites/[tenantKey]/[slug]">): Promise<Metadata> {
  const { site, update } = await load(params);
  const url = site.absolute(`/${update.slug}`);
  const description = describe(update);
  const image = { url: site.absolute(`/${update.slug}/og.png`), width: 1200, height: 630, alt: update.title };
  return {
    title: update.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      title: update.title,
      description,
      publishedTime: update.publishedAt.toISOString(),
      modifiedTime: update.updatedAt.toISOString(),
      url,
      images: [image],
    },
    twitter: { card: "summary_large_image", title: update.title, description, images: [image.url] },
  };
}

export default async function SiteUpdatePage({ params }: PageProps<"/sites/[tenantKey]/[slug]">) {
  const { site, update } = await load(params);
  const subscribe = await getSubscribeInfo(site.tenant.id);
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: update.title,
          description: describe(update),
          datePublished: update.publishedAt.toISOString(),
          dateModified: update.updatedAt.toISOString(),
          url: site.absolute(`/${update.slug}`),
          image: site.absolute(`/${update.slug}/og.png`),
          ...(update.version ? { version: update.version } : {}),
          keywords: update.tags.map((tag) => tag.name).join(", ") || undefined,
          isPartOf: { "@type": "Blog", name: `${site.tenant.name} Changelog`, url: site.absolute("/") },
          publisher: { "@type": "Organization", name: site.tenant.name },
        }}
      />
      <UpdateArticle
        update={update}
        homeHref={site.href("/")}
        newer={update.neighbors.newer}
        older={update.neighbors.older}
        versions={update.versionNeighbors}
        tags={update.tags}
        related={update.related}
        hrefFor={(slug) => site.href(`/${slug}`)}
        subscribe={
          subscribe ? (
            <SubscribeForm action={site.href("/subscribe/submit")} products={subscribe.products} statement={subscribe.statement.text} privacyPolicyUrl={subscribe.privacyPolicyUrl} />
          ) : null
        }
      />
    </>
  );
}
