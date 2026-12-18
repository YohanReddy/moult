import type { Root } from "mdast";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { formatDate } from "@/lib/format";
import { MdxContent } from "./mdx-content";

export type SiteUpdate = {
  slug: string;
  title: string;
  summary: string;
  productName: string;
  publishedAt: Date | string | null;
  tree: Root | null;
};

function Unavailable() {
  return <p className="text-fg-muted">This update could not be displayed.</p>;
}

/** A full update page. `hrefFor` builds links so previews and custom domains share this view. */
export function UpdateArticle({
  update,
  homeHref,
  older,
  newer,
  hrefFor,
}: {
  update: SiteUpdate;
  homeHref: string;
  older?: { slug: string; title: string } | null;
  newer?: { slug: string; title: string } | null;
  hrefFor: (slug: string) => string;
}) {
  return (
    <article className="mx-auto max-w-prose px-5 pt-10 pb-16 sm:px-0 sm:pt-14">
      <Link href={homeHref} className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> All updates
      </Link>

      <header className="flex flex-col gap-4 pt-10 pb-8">
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-subtle">
          {update.publishedAt ? (
            <>
              <time dateTime={new Date(update.publishedAt).toISOString()}>{formatDate(update.publishedAt, "long")}</time>
              <span aria-hidden>·</span>
            </>
          ) : null}
          <span>{update.productName}</span>
        </div>
        <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{update.title}</h1>
        {update.summary ? <p className="text-lg text-fg-muted text-pretty">{update.summary}</p> : null}
      </header>

      <div className="border-t pt-8">{update.tree ? <MdxContent tree={update.tree} /> : <Unavailable />}</div>

      {older || newer ? (
        <nav aria-label="More updates" className="mt-16 grid gap-3 border-t pt-8 sm:grid-cols-2">
          {older ? (
            <Link href={hrefFor(older.slug)} className="group flex flex-col gap-1 rounded-lg border p-4 hover:border-border-strong">
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                <ArrowLeft className="size-3.5" aria-hidden /> Older
              </span>
              <span className="text-base font-medium group-hover:underline">{older.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {newer ? (
            <Link
              href={hrefFor(newer.slug)}
              className="group flex flex-col items-end gap-1 rounded-lg border p-4 text-right hover:border-border-strong"
            >
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                Newer <ArrowRight className="size-3.5" aria-hidden />
              </span>
              <span className="text-base font-medium group-hover:underline">{newer.title}</span>
            </Link>
          ) : null}
        </nav>
      ) : null}
    </article>
  );
}

export function FeedEntry({ update, href }: { update: SiteUpdate; href: string }) {
  return (
    <li className="flex flex-col gap-3 border-t py-10 md:flex-row md:gap-10">
      <div className="text-sm text-fg-subtle md:w-40 md:shrink-0 md:pt-2">
        {update.publishedAt ? (
          <time dateTime={new Date(update.publishedAt).toISOString()} className="tabular-nums">
            {formatDate(update.publishedAt, "long")}
          </time>
        ) : null}
      </div>
      <article className="flex min-w-0 max-w-prose flex-col gap-4">
        <span className="text-xs font-medium text-fg-muted">{update.productName}</span>
        <h2 className="font-site-display text-2xl font-medium tracking-tight text-balance">
          <Link href={href} className="hover:underline hover:decoration-fg-faint hover:underline-offset-4">
            {update.title}
          </Link>
        </h2>
        {update.tree ? <MdxContent tree={update.tree} excerpt /> : null}
        <Link href={href} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-accent-text hover:underline">
          Read the full update <ArrowRight className="size-4" aria-hidden />
          <span className="sr-only">: {update.title}</span>
        </Link>
      </article>
    </li>
  );
}
