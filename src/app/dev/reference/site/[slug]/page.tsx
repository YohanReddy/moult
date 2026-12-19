import type { Metadata } from "next";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFrame } from "@/components/site/site-frame";
import { DEFAULT_THEME } from "@/lib/theme/schema";
import { themeStylesheet } from "@/lib/theme/style";
import { ThemeToggle } from "@/components/theme-toggle";
import { formatDate, publishedUpdates, workspace } from "../../fixtures";
import { Blocks } from "../blocks";

export function generateStaticParams() {
  return publishedUpdates.map((update) => ({ slug: update.slug }));
}

function find(slug: string) {
  return publishedUpdates.find((update) => update.slug === slug);
}

export async function generateMetadata({ params }: PageProps<"/dev/reference/site/[slug]">): Promise<Metadata> {
  const update = find((await params).slug);
  return update ? { title: update.title, description: update.summary } : {};
}

export default async function SiteUpdateReference({ params }: PageProps<"/dev/reference/site/[slug]">) {
  const { slug } = await params;
  const index = publishedUpdates.findIndex((update) => update.slug === slug);
  if (index === -1) notFound();
  const update = publishedUpdates[index];
  const newer = publishedUpdates[index - 1];
  const older = publishedUpdates[index + 1];
  const related = publishedUpdates
    .filter((candidate) => candidate.slug !== slug && candidate.product === update.product)
    .slice(0, 2);

  return (
    <SiteFrame
      name={workspace.name}
      homeHref="/dev/reference/site"
      theme={DEFAULT_THEME}
      images={{ logoLight: null, logoDark: null }}
      stylesheet={themeStylesheet(DEFAULT_THEME)}
      search={<ThemeToggle />}
      badgeHref="/"
    >
      <article className="mx-auto max-w-prose px-5 pt-10 pb-16 sm:px-0 sm:pt-14">
        <Link
          href="/dev/reference/site"
          className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" aria-hidden /> All updates
        </Link>

        <header className="flex flex-col gap-4 pt-10 pb-8">
          <div className="flex flex-wrap items-center gap-2 text-sm text-fg-subtle">
            <time dateTime={update.date}>{formatDate(update.date, "long")}</time>
            <span aria-hidden>·</span>
            <span>{update.product}</span>
            <span aria-hidden>·</span>
            <span className={update.category === "Fixed" ? undefined : "text-accent-text"}>{update.category}</span>
            {update.version ? (
              <span className="rounded-sm border px-1.5 font-mono text-xs text-fg-muted">v{update.version}</span>
            ) : null}
          </div>
          <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{update.title}</h1>
          <p className="text-lg text-fg-muted text-pretty">{update.summary}</p>
          <p className="text-sm text-fg-subtle">By {update.author}</p>
        </header>

        <div className="border-t pt-8">
          <Blocks blocks={update.body} />
        </div>

        <nav aria-label="More updates" className="mt-16 grid gap-3 border-t pt-8 sm:grid-cols-2">
          {older ? (
            <Link href={`/dev/reference/site/${older.slug}`} className="group flex flex-col gap-1 rounded-lg border p-4 hover:border-border-strong">
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                <ArrowLeft className="size-3.5" aria-hidden /> Older
              </span>
              <span className="text-base font-medium group-hover:underline">{older.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {newer ? (
            <Link href={`/dev/reference/site/${newer.slug}`} className="group flex flex-col items-end gap-1 rounded-lg border p-4 text-right hover:border-border-strong">
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                Newer <ArrowRight className="size-3.5" aria-hidden />
              </span>
              <span className="text-base font-medium group-hover:underline">{newer.title}</span>
            </Link>
          ) : null}
        </nav>

        {related.length > 0 ? (
          <section aria-labelledby="related-title" className="mt-12">
            <h2 id="related-title" className="text-sm font-medium text-fg-muted">
              More from {update.product}
            </h2>
            <ul className="mt-3 flex flex-col divide-y border-y">
              {related.map((item) => (
                <li key={item.slug}>
                  <Link href={`/dev/reference/site/${item.slug}`} className="flex items-baseline justify-between gap-4 py-3 hover:text-accent-text">
                    <span className="text-base font-medium">{item.title}</span>
                    <time dateTime={item.date} className="shrink-0 text-sm text-fg-subtle tabular-nums">
                      {formatDate(item.date)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </article>
    </SiteFrame>
  );
}
