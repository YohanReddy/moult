import type { Root } from "mdast";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CategoryLabel } from "@/components/updates/category-badge";
import { formatDate } from "@/lib/format";
import { MdxContent } from "./mdx-content";

export type SiteUpdate = {
  slug: string;
  title: string;
  summary: string;
  productName: string;
  publishedAt: Date | string | null;
  tree: Root | null;
  version?: string | null;
  categoryName?: string | null;
  categoryColor?: string | null;
};

type LinkTarget = { slug: string; title: string; version?: string | null };

function Unavailable() {
  return <p className="text-fg-muted">This update could not be displayed.</p>;
}

function Meta({ update }: { update: SiteUpdate }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-subtle">
      {update.publishedAt ? (
        <>
          <time dateTime={new Date(update.publishedAt).toISOString()} className="tabular-nums">
            {formatDate(update.publishedAt, "long")}
          </time>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <span>{update.productName}</span>
      {update.version ? (
        <>
          <span aria-hidden>·</span>
          <span className="font-mono text-xs">{update.version}</span>
        </>
      ) : null}
      {update.categoryName && update.categoryColor ? (
        <>
          <span aria-hidden>·</span>
          <CategoryLabel name={update.categoryName} color={update.categoryColor} />
        </>
      ) : null}
    </div>
  );
}

function PairNav({ label, older, newer, olderLabel, newerLabel, hrefFor }: {
  label: string;
  older: LinkTarget | null;
  newer: LinkTarget | null;
  olderLabel: string;
  newerLabel: string;
  hrefFor: (slug: string) => string;
}) {
  if (!older && !newer) return null;
  return (
    <nav aria-label={label} className="grid gap-3 sm:grid-cols-2">
      {older ? (
        <Link href={hrefFor(older.slug)} className="group flex flex-col gap-1 rounded-lg border p-4 hover:border-border-strong">
          <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
            <ArrowLeft className="size-3.5" aria-hidden /> {olderLabel}
            {older.version ? <span className="font-mono">{older.version}</span> : null}
          </span>
          <span className="text-base font-medium group-hover:underline">{older.title}</span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
      {newer ? (
        <Link href={hrefFor(newer.slug)} className="group flex flex-col items-end gap-1 rounded-lg border p-4 text-right hover:border-border-strong">
          <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
            {newer.version ? <span className="font-mono">{newer.version}</span> : null}
            {newerLabel} <ArrowRight className="size-3.5" aria-hidden />
          </span>
          <span className="text-base font-medium group-hover:underline">{newer.title}</span>
        </Link>
      ) : null}
    </nav>
  );
}

/** A full update page. `hrefFor` builds links so previews, custom domains and base paths share this view. */
export function UpdateArticle({
  update,
  homeHref,
  older,
  newer,
  versions,
  tags,
  related,
  hrefFor,
  subscribe,
}: {
  update: SiteUpdate;
  homeHref: string;
  older?: LinkTarget | null;
  newer?: LinkTarget | null;
  versions?: { older: LinkTarget | null; newer: LinkTarget | null } | null;
  tags?: { id: string; name: string }[];
  related?: { slug: string; title: string; productName: string; publishedAt: Date | string }[];
  hrefFor: (slug: string) => string;
  /** The subscribe form, when the site takes subscribers. */
  subscribe?: ReactNode;
}) {
  return (
    <article className="mx-auto max-w-prose px-5 pt-10 pb-16 sm:px-0 sm:pt-14">
      <Link href={homeHref} className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> All updates
      </Link>

      <header className="flex flex-col gap-4 pt-10 pb-8">
        <Meta update={update} />
        <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{update.title}</h1>
        {update.summary ? <p className="text-lg text-fg-muted text-pretty">{update.summary}</p> : null}
      </header>

      <div className="border-t pt-8">{update.tree ? <MdxContent tree={update.tree} /> : <Unavailable />}</div>

      {tags?.length ? (
        <ul aria-label="Tags" className="mt-10 flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li key={tag.id} className="rounded-md bg-subtle px-2 py-0.5 text-sm text-fg-muted">
              {tag.name}
            </li>
          ))}
        </ul>
      ) : null}

      {subscribe ? (
        <section aria-labelledby="subscribe-heading" className="mt-16 flex flex-col gap-4 border-t pt-8">
          <h2 id="subscribe-heading" className="text-lg font-medium">
            Get the next one by email
          </h2>
          {subscribe}
        </section>
      ) : null}

      <div className="mt-16 flex flex-col gap-10 border-t pt-8">
        {versions ? (
          <PairNav label={`${update.productName} versions`} older={versions.older} newer={versions.newer} olderLabel="Previous version" newerLabel="Next version" hrefFor={hrefFor} />
        ) : null}

        {related?.length ? (
          <section aria-labelledby="related-heading" className="flex flex-col gap-3">
            <h2 id="related-heading" className="text-sm font-medium text-fg-muted">
              Related updates
            </h2>
            <ul className="flex flex-col">
              {related.map((item) => (
                <li key={item.slug} className="border-t first:border-t-0">
                  <Link href={hrefFor(item.slug)} className="group flex flex-col gap-0.5 py-3">
                    <span className="font-medium group-hover:underline">{item.title}</span>
                    <span className="text-sm text-fg-subtle">
                      {item.productName} · <time dateTime={new Date(item.publishedAt).toISOString()}>{formatDate(item.publishedAt, "long")}</time>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Skip links the version menu above already offers. */}
        <PairNav
          label="More updates"
          older={older && older.slug !== versions?.older?.slug ? older : null}
          newer={newer && newer.slug !== versions?.newer?.slug ? newer : null}
          olderLabel="Older"
          newerLabel="Newer"
          hrefFor={hrefFor}
        />
      </div>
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
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-fg-muted">
          <span>{update.productName}</span>
          {update.version ? <span className="font-mono font-normal text-fg-subtle">{update.version}</span> : null}
          {update.categoryName && update.categoryColor ? <CategoryLabel name={update.categoryName} color={update.categoryColor} className="font-normal" /> : null}
        </div>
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
