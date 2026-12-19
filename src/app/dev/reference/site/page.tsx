import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { SiteFrame } from "@/components/site/site-frame";
import { DEFAULT_THEME } from "@/lib/theme/schema";
import { themeStylesheet } from "@/lib/theme/style";
import { Skeleton } from "@/components/ui/feedback";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/cn";
import { formatDate, publishedUpdates, workspace } from "../fixtures";
import { Blocks } from "./blocks";

export const metadata: Metadata = { title: `${workspace.name} Changelog` };

const products = ["Platform", "CLI", "API"] as const;

function ProductFilter({ active }: { active?: string }) {
  const items = [{ label: "All", href: "/dev/reference/site", value: undefined }, ...products.map((p) => ({ label: p, href: `/dev/reference/site?product=${p}`, value: p }))];
  return (
    <nav aria-label="Filter by product" className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={active === item.value ? "page" : undefined}
          className={cn(
            "inline-flex h-8 items-center rounded-full border px-3.5 text-sm text-fg-muted transition-colors hover:border-border-strong hover:text-fg",
            "aria-[current=page]:border-fg aria-[current=page]:bg-fg aria-[current=page]:text-surface",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

async function Feed({ searchParams }: { searchParams: PageProps<"/dev/reference/site">["searchParams"] }) {
  const { product } = await searchParams;
  const active = typeof product === "string" && products.includes(product as (typeof products)[number]) ? product : undefined;
  const entries = publishedUpdates.filter((update) => !active || update.product === active);

  return (
    <>
      <ProductFilter active={active} />
      <ol className="mt-10 flex flex-col">
        {entries.map((update) => (
          <li key={update.slug} className="flex flex-col gap-3 border-t py-10 md:flex-row md:gap-10">
            <div className="flex items-center gap-2 text-sm text-fg-subtle md:w-40 md:shrink-0 md:flex-col md:items-start md:gap-1 md:pt-2">
              <time dateTime={update.date} className="tabular-nums">
                {formatDate(update.date, "long")}
              </time>
              {update.version ? <span className="font-mono text-xs">v{update.version}</span> : null}
            </div>
            <article className="flex max-w-prose flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                <span className="text-fg-muted">{update.product}</span>
                <span aria-hidden className="text-fg-faint">/</span>
                <span className={update.category === "Fixed" ? "text-fg-muted" : "text-accent-text"}>{update.category}</span>
              </div>
              <h2 className="font-site-display text-2xl font-medium tracking-tight text-balance">
                <Link href={`/dev/reference/site/${update.slug}`} className="hover:underline hover:decoration-fg-faint hover:underline-offset-4">
                  {update.title}
                </Link>
              </h2>
              <Blocks blocks={update.body} excerpt />
              <Link
                href={`/dev/reference/site/${update.slug}`}
                className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-accent-text hover:underline"
              >
                Read the full update <ArrowRight className="size-4" aria-hidden />
                <span className="sr-only">: {update.title}</span>
              </Link>
            </article>
          </li>
        ))}
      </ol>
    </>
  );
}

function FeedSkeleton() {
  return (
    <div role="status" aria-busy className="flex flex-col gap-10">
      <span className="sr-only">Loading updates</span>
      <Skeleton className="h-8 w-64 rounded-full" />
      {[0, 1].map((index) => (
        <div key={index} className="flex flex-col gap-3 border-t pt-10 md:pl-48">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      ))}
    </div>
  );
}

export default function SiteFeedReference({ searchParams }: PageProps<"/dev/reference/site">) {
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
      <div className="mx-auto max-w-site px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
        <div className="flex max-w-2xl flex-col gap-3 pb-10">
          <h1 className="font-site-display text-3xl font-medium tracking-tight">What’s new in {workspace.name}</h1>
          <p className="text-lg text-fg-muted">New features, improvements and fixes to the platform, CLI and API.</p>
        </div>
        <Suspense fallback={<FeedSkeleton />}>
          <Feed searchParams={searchParams} />
        </Suspense>
      </div>
    </SiteFrame>
  );
}
