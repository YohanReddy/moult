import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { env } from "@/lib/env";

export const metadata: Metadata = { metadataBase: new URL(env.APP_URL) };

const navLink = "rounded-md px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-site items-center gap-1 px-4 sm:px-8">
          <Link href="/" className="mr-3 text-md font-semibold tracking-tight">
            Moult
          </Link>
          <nav aria-label="Main" className="flex items-center">
            <Link href="/pricing" className={navLink}>
              Pricing
            </Link>
            <Link href="/docs/api" className={navLink}>
              Docs
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/sign-in" className={navLink}>
              Sign in
            </Link>
            <Link href="/sign-up" className={buttonClasses({ variant: "primary", className: "hidden sm:inline-flex" })}>
              Start free
            </Link>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-site flex-wrap gap-x-5 gap-y-2 px-4 py-8 text-sm text-fg-subtle sm:px-8">
          <span className="mr-auto">Moult. Everything your product ships.</span>
          <Link href="/pricing" className="hover:text-fg">
            Pricing
          </Link>
          <Link href="/docs/widget" className="hover:text-fg">
            Widget
          </Link>
          <Link href="/docs/api" className="hover:text-fg">
            API
          </Link>
        </div>
      </footer>
    </div>
  );
}
