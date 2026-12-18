import { Rss } from "lucide-react";
import { FeedEntry } from "@/components/site/update-views";
import { loadSite } from "./data";

export default async function SiteFeed({ params }: PageProps<"/sites/[tenantKey]">) {
  const { tenantKey } = await params;
  const { tenant, feed } = await loadSite(tenantKey);
  return (
    <div className="mx-auto max-w-site px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
      <div className="flex max-w-2xl flex-col gap-3 pb-10">
        <h1 className="font-site-display text-3xl font-medium tracking-tight">What’s new in {tenant.name}</h1>
        <p className="text-lg text-fg-muted">New features, improvements and fixes, as they ship.</p>
        <a href="/rss.xml" className="inline-flex w-fit items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
          <Rss className="size-4" aria-hidden /> RSS feed
        </a>
      </div>
      {feed.length === 0 ? (
        <p className="border-t py-16 text-center text-fg-muted">Nothing published yet. Check back soon.</p>
      ) : (
        <ol className="flex flex-col">
          {feed.map((update) => (
            <FeedEntry key={update.slug} update={update} href={`/${update.slug}`} />
          ))}
        </ol>
      )}
    </div>
  );
}
