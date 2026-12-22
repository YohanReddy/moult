import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";

/** Building blocks shared by the documentation pages. */

export function DocsHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-base text-fg-muted text-pretty">{children}</p>
    </header>
  );
}

export function Code({ children, label }: { children: string; label: string }) {
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="flex items-center justify-between gap-2 text-xs font-medium text-fg-muted">
        {label}
        <CopyButton value={children} label={label} />
      </figcaption>
      <pre className="overflow-x-auto rounded-md border bg-subtle p-3 font-mono text-xs leading-5" tabIndex={0} aria-label={label}>
        <code>{children}</code>
      </pre>
    </figure>
  );
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h2 id={id} className="scroll-mt-20 text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="rounded-xs bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>;
}

export function DocsTable({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-md border" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-subtle text-xs text-fg-muted">
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col" className="px-3 py-2 font-medium">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t align-top">
              {row.map((cell, column) => (
                <td key={column} className="px-3 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
