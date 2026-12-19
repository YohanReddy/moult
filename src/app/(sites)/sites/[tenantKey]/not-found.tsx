import Link from "next/link";

/** Shown on client-side navigation to a page that no longer exists. Direct requests get Proxy's 404. */
export default function SiteNotFound() {
  return (
    <div className="mx-auto flex max-w-prose flex-col items-start gap-4 px-5 py-24 sm:px-0">
      <p className="text-sm text-fg-subtle">404</p>
      <h1 className="font-site-display text-3xl font-medium tracking-tight">This page isn’t here</h1>
      <p className="text-fg-muted">The update may have been moved or unpublished, or the address has a typo.</p>
      <Link href="/" className="text-sm font-medium text-accent-text hover:underline">
        See all updates
      </Link>
    </div>
  );
}
