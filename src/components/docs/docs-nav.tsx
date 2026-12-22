"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const pages = [
  { href: "/docs/widget", label: "In-app widget" },
  { href: "/docs/api", label: "REST API" },
  { href: "/docs/webhooks", label: "Webhooks" },
  { href: "/docs/cli", label: "CLI and CI" },
  { href: "/docs/github", label: "GitHub" },
  { href: "/docs/files", label: "Files, import and export" },
  { href: "/docs/guides/subdirectory", label: "Subdirectory hosting" },
  { href: "/docs/ai", label: "AI" },
  { href: "/docs/privacy", label: "Analytics and privacy" },
];

export function DocsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Documentation" className="flex gap-1 overflow-x-auto border-b px-4 py-2 sm:px-6">
      {pages.map((page) => (
        <Link
          key={page.href}
          href={page.href}
          aria-current={pathname === page.href ? "page" : undefined}
          className="shrink-0 rounded-md px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg aria-[current=page]:bg-muted aria-[current=page]:text-fg"
        >
          {page.label}
        </Link>
      ))}
    </nav>
  );
}
