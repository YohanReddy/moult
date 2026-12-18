import Link from "next/link";

export default function SiteNotFound() {
  return (
    <div className="mx-auto flex max-w-prose flex-col items-start gap-4 px-5 py-24 sm:px-0">
      <p className="text-sm text-fg-subtle">404</p>
      <h1 className="font-site-display text-3xl font-medium tracking-tight">This update does not exist</h1>
      <p className="text-fg-muted">It may have been unpublished, or the address has a typo.</p>
      <Link href="/" className="text-sm font-medium text-accent-text hover:underline">
        See all updates
      </Link>
    </div>
  );
}
