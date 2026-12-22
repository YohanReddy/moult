import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({ title, children, docs, action }: { title: string; children: ReactNode; docs: { href: string; label: string }; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-fg-muted">
          {children}{" "}
          <Link href={docs.href} className="text-accent-text underline underline-offset-2">
            {docs.label}
          </Link>
        </p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
