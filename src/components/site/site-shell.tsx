import Link from "next/link";
import type { ReactNode } from "react";
import { siteFontVariables } from "./fonts";

/** Default public theme frame: header, content column, footer with the Moult badge. */
export function SiteShell({
  name,
  homeHref,
  actions,
  children,
}: {
  name: string;
  homeHref: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`${siteFontVariables} flex min-h-dvh flex-col bg-surface font-site-body text-fg`}>
      <header className="sticky top-0 z-20 border-b bg-surface">
        <div className="mx-auto flex h-14 max-w-site items-center gap-3 px-5 sm:px-8">
          <Link href={homeHref} className="flex items-center gap-2.5 rounded-sm">
            <span aria-hidden className="grid size-7 place-items-center rounded-md bg-fg text-sm font-semibold text-surface">
              {name.slice(0, 1)}
            </span>
            <span className="text-base font-semibold">{name}</span>
            <span className="text-base text-fg-subtle">Changelog</span>
          </Link>
          <div className="ml-auto flex items-center gap-1">{actions}</div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-site flex-col gap-2 px-5 py-8 text-sm text-fg-subtle sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>© 2026 {name}</span>
          <span className="inline-flex items-center gap-1.5">
            Published with <span className="font-medium text-fg-muted">Moult</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
