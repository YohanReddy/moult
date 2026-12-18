import { Info, Link2, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/*
 * Default theme renderings for the allowlisted MDX elements (D1).
 * The MDX renderer in Phase 1 maps validated AST nodes onto these components.
 */

export function Prose({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-5 text-md text-fg", className)}>{children}</div>;
}

export function Paragraph({ children }: { children: ReactNode }) {
  return <p className="text-pretty">{children}</p>;
}

export function Heading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="group mt-4 flex scroll-mt-20 items-center gap-2 font-site-display text-xl font-medium tracking-tight">
      {children}
      <a
        href={`#${id}`}
        className="rounded-sm text-fg-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-fg-subtle focus-visible:opacity-100"
        aria-label="Link to this section"
      >
        <Link2 className="size-4" aria-hidden />
      </a>
    </h2>
  );
}

export function List({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-fg-faint">
      {items.map((item) => (
        <li key={item} className="pl-1">
          {item}
        </li>
      ))}
    </ul>
  );
}

export function Callout({ tone, children }: { tone: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "info" ? Info : TriangleAlert;
  return (
    <aside
      className={cn(
        "flex gap-3 rounded-lg px-4 py-3 text-base",
        tone === "info" ? "bg-accent-subtle text-accent-subtle-fg" : "bg-warning-subtle text-warning-subtle-fg",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </aside>
  );
}

export function CodeBlock({ language, code }: { language: string; code: string }) {
  return (
    <figure className="overflow-hidden rounded-lg border bg-subtle">
      <figcaption className="border-b px-4 py-1.5 font-mono text-xs text-fg-subtle">{language}</figcaption>
      <pre tabIndex={0} className="overflow-x-auto px-4 py-3 font-mono text-sm text-fg focus-visible:outline-offset-0">
        <code>{code}</code>
      </pre>
    </figure>
  );
}
