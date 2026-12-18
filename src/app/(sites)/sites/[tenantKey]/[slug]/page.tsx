import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UpdateArticle } from "@/components/site/update-views";
import { getSiteUpdate } from "@/server/services/site";
import { loadSite } from "../data";

async function load(params: PageProps<"/sites/[tenantKey]/[slug]">["params"]) {
  const { tenantKey, slug } = await params;
  const { tenant, feed } = await loadSite(tenantKey);
  const update = await getSiteUpdate(tenant.id, decodeURIComponent(slug));
  if (!update) notFound();
  const index = feed.findIndex((entry) => entry.slug === update.slug);
  return { update, newer: index > 0 ? feed[index - 1] : null, older: index >= 0 ? (feed[index + 1] ?? null) : null };
}

export async function generateMetadata({ params }: PageProps<"/sites/[tenantKey]/[slug]">): Promise<Metadata> {
  const { update } = await load(params);
  return {
    title: update.title,
    description: update.summary || undefined,
    alternates: { canonical: `/${update.slug}` },
    openGraph: {
      type: "article",
      title: update.title,
      description: update.summary || undefined,
      publishedTime: update.publishedAt?.toISOString(),
      url: `/${update.slug}`,
    },
  };
}

export default async function SiteUpdatePage({ params }: PageProps<"/sites/[tenantKey]/[slug]">) {
  const { update, newer, older } = await load(params);
  return <UpdateArticle update={update} homeHref="/" newer={newer} older={older} hrefFor={(slug) => `/${slug}`} />;
}
