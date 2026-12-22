"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Links between the pages of one dashboard section. `exact` is for a tab whose address starts the others'. */
export function SectionTabs({ label, tabs }: { label: string; tabs: { href: string; label: string; exact?: boolean }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="flex gap-4 overflow-x-auto border-b">
      {tabs.map(({ href, label: name, exact }) => (
        <Link
          key={href}
          href={href}
          aria-current={(exact ? pathname === href : pathname.startsWith(href)) ? "page" : undefined}
          className="-mb-px inline-flex h-9 shrink-0 items-center border-b-2 border-transparent text-sm font-medium text-fg-muted hover:text-fg aria-[current=page]:border-fg aria-[current=page]:text-fg"
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
